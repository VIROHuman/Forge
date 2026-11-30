import fs from 'node:fs'
import path from 'node:path'
import { runDir, writeJson } from './artifacts.js'
import { LIMITS, config } from './config.js'
import { safeStoredName } from './security/upload.js'
import { getRun, persistRun, putRun, setStatus, type RunRecord } from './db/store.js'
import { BudgetExceeded, RunBudget } from './llm/budget.js'
import { Cancelled, emit, running } from './events.js'
import { applyNarrow, assessGroundability } from './stages/groundability.js'
import { generateAgent } from './stages/generator.js'
import { generateEvalSet } from './stages/evalgen.js'
import { buildRequirements, generateQuestions, ingestFolder } from './stages/intake.js'
import { evalAgent } from './stages/judge.js'
import { runJudgeCalibration } from './stages/judgeCalibration.js'
import {
  MAX_ITERS,
  applyChange,
  buildIteration,
  proposePatches,
  scoreResults,
} from './stages/optimizer.js'
import { writeReport } from './stages/report.js'
import { runTournament } from './stages/tournament.js'
import type { AgentDefinition, RunOptions } from './types.js'
import { id } from './util/text.js'

const jobs = new Map<string, Promise<void>>()

export function startRunJob(runId: string, docsFolder: string) {
  const p = executeRun(runId, docsFolder).catch((e) => console.error('[run]', runId, e))
  jobs.set(runId, p)
  return p
}

export async function executeRun(runId: string, docsFolder: string) {
  const rec = getRun(runId)
  const budget = new RunBudget(rec.options.budgetTokens, rec.options.budgetSeconds)
  try {
    setStatus(runId, 'running', 'intake')
    running(rec, 'intake', `Ingesting documents`)
    await ingestFolder(rec, docsFolder, budget)
    emit(rec, 'intake', `Parsed ${rec.docs.length} documents, ${rec.chunks.length} chunks.`)

    running(rec, 'clarify', 'Drafting clarifying questions')
    await generateQuestions(rec, budget)
    if (rec.options.unattended) {
      emit(rec, 'clarify', 'Unattended: auto-answering with labelled assumptions.', 'warn')
      await buildRequirements(rec, { useDefaults: true }, budget)
    } else {
      setStatus(runId, 'awaiting_answers', 'clarify')
      emit(rec, 'clarify', `Paused for ${rec.questions.length} questions (cap ${LIMITS.maxQuestions}).`, 'warn')
      await waitFor(rec, 'answers')
      if (rec.summary.status === 'cancelled') throw new Cancelled()
      if (!rec.requirements) await buildRequirements(rec, { useDefaults: true }, budget)
    }

    running(rec, 'requirements', 'Requirements ready')
    if (rec.options.humanCheckpoint && !rec.options.unattended) {
      setStatus(runId, 'awaiting_approval', 'requirements')
      emit(rec, 'requirements', 'Human checkpoint: review requirements before generation.', 'warn')
      await waitFor(rec, 'approval')
    }

    running(rec, 'groundability', 'Checking groundability')
    const g = await assessGroundability(rec, budget)
    emit(rec, 'groundability', g.summary, g.verdict === 'ok' ? 'info' : g.verdict === 'blocked' ? 'error' : 'warn')
    if (g.verdict === 'blocked') {
      if (rec.options.unattended) {
        applyNarrow(rec)
        emit(rec, 'groundability', 'Unattended: auto-narrowed scope after block.', 'warn')
      } else {
        setStatus(runId, 'blocked', 'groundability')
        const action = await waitForResume(rec)
        if (action === 'abort') {
          setStatus(runId, 'cancelled', 'groundability')
          return
        }
        applyNarrow(rec)
        emit(rec, 'groundability', 'Scope narrowed; continuing.')
      }
    }

    if (rec.summary.status === 'cancelled') throw new Cancelled()
    running(rec, 'generation', 'Generating agent definition')
    let agent = await generateAgent(rec, budget, 1)
    emit(rec, 'generation', `Attached tools: ${agent.tools.map((t) => t.name).join(', ') || 'none'}.`)

    running(rec, 'evalgen', 'Generating eval set')
    await generateEvalSet(rec, budget)
    emit(rec, 'evalgen', `${rec.evals.length} validated cases.`)

    let tournament
    if (rec.options.tournament) {
      const t = await runTournament(rec, agent, budget, path.join(runDir(runId), 'docs'))
      agent = t.agent
      tournament = t.tournament
      rec.agents[rec.agents.length - 1] = agent
      writeJson(runId, 'agent.v1.json', agent)
    }

    const cal = runJudgeCalibration(rec)
    if (cal.warn) emit(rec, 'baseline', `Judge calibration ${cal.accuracy} is below threshold.`, 'warn')

    const docsDir = path.join(runDir(runId), 'docs')
    running(rec, 'baseline', 'Scoring baseline')
    const t0 = Date.now()
    const tokensBefore = budget.tokens
    const results = await evalAgent(rec, agent, 0, budget, docsDir)
    rec.results.push(...results)
    writeJson(runId, 'case_results/iter-0.jsonl', results)
    const scored0 = scoreResults(results, rec.evals)
    rec.iterations.push(
      buildIteration(0, 'baseline', null, scored0, [], [], budget.tokens - tokensBefore, Date.now() - t0, 'Baseline'),
    )
    writeJson(runId, 'iterations/iter-0(baseline).json', rec.iterations[0])
    rec.summary.baselineScore = scored0.overall
    emit(
      rec,
      'baseline',
      `Baseline ${(scored0.overall * 100).toFixed(1)}% (dev ${(scored0.dev * 100).toFixed(1)}%, holdout ${(scored0.holdout * 100).toFixed(1)}%).`,
    )

    let current = agent
    for (let n = 1; n <= MAX_ITERS; n++) {
      if (rec.summary.status === 'cancelled') throw new Cancelled()
      running(rec, 'iteration', `Optimizer iteration ${n}`)
      const last = rec.results.filter((r) => r.iteration === n - 1)
      const failed = rec.evals
        .filter((e) => e.split === 'dev')
        .map((c) => ({ c, r: last.find((x) => x.caseId === c.id)! }))
        .filter((x) => x.r && !x.r.pass)
      if (!failed.length) {
        emit(rec, 'iteration', 'No dev failures; stopping.')
        break
      }
      const startTok = budget.tokens
      const startT = Date.now()
      const patches = await proposePatches(rec, current, failed, budget)
      if (!patches.length) {
        emit(rec, 'iteration', 'No valid patch (anti-overfit or empty). Stopping.', 'warn')
        break
      }
      let next: AgentDefinition = current
      for (const ch of patches) next = applyChange(next, ch)
      const newResults = await evalAgent(rec, next, n, budget, docsDir)
      rec.results.push(...newResults)
      writeJson(runId, `case_results/iter-${n}.jsonl`, newResults)
      const scored = scoreResults(newResults, rec.evals)
      const prevHold = rec.iterations.at(-1)!.holdoutScore
      const prevDev = rec.iterations.at(-1)!.devScore
      const regressions = newResults
        .filter((r) => {
          const old = last.find((x) => x.caseId === r.caseId)
          return old?.pass && !r.pass
        })
        .map((r) => r.caseId)
      const accept = scored.dev > prevDev + 1e-9 && scored.holdout >= prevHold - LIMITS.holdoutDropTolerance
      const gain = scored.dev - prevDev
      if (gain < LIMITS.minIterationGain && n > 1) {
        rec.iterations.push(
          buildIteration(
            n,
            'reverted',
            rec.iterations.at(-1)!.scoreAfter,
            scored,
            patches,
            regressions,
            budget.tokens - startTok,
            Date.now() - startT,
            'Stopped: iteration no longer paying for itself.',
          ),
        )
        writeJson(runId, `iterations/iter-${n}.json`, rec.iterations.at(-1))
        emit(rec, 'iteration', 'Early stop: gain below epsilon.', 'warn')
        budget.stoppedEarly = true
        budget.reason = 'iteration no longer paying for itself'
        break
      }
      if (accept) {
        current = next
        rec.agents.push(current)
        writeJson(runId, `agent.v${current.version}.json`, current)
        rec.iterations.push(
          buildIteration(n, 'accepted', rec.iterations.at(-1)!.scoreAfter, scored, patches, regressions, budget.tokens - startTok, Date.now() - startT),
        )
        emit(rec, 'iteration', `Iteration ${n} accepted: ${(scored.overall * 100).toFixed(1)}%.`)
      } else {
        rec.iterations.push(
          buildIteration(
            n,
            'reverted',
            rec.iterations.at(-1)!.scoreAfter,
            scored,
            patches,
            regressions,
            budget.tokens - startTok,
            Date.now() - startT,
            'Holdout dropped or dev did not improve.',
          ),
        )
        emit(rec, 'iteration', `Iteration ${n} reverted.`, 'warn')
      }
      writeJson(runId, `iterations/iter-${n}.json`, rec.iterations.at(-1))
    }

    running(rec, 'report', 'Writing report')
    const uncertain = rec.results.filter((r) => r.iteration === rec.iterations.at(-1)?.n && r.judgeUncertain).length
    writeReport(rec, budget, { tournament, calAccuracy: cal.accuracy, uncertain })
    setStatus(runId, 'completed', 'report')
    emit(rec, 'report', `Completed. Final score ${((rec.summary.finalScore ?? 0) * 100).toFixed(1)}%.`)
    persistRun(rec)
  } catch (e) {
    if (e instanceof Cancelled) {
      setStatus(runId, 'cancelled', rec.summary.currentStage)
      emit(rec, rec.summary.currentStage, 'Cancelled.', 'warn')
      return
    }
    if (e instanceof BudgetExceeded) {
      emit(rec, rec.summary.currentStage, e.message, 'warn')
      try {
        writeReport(rec, budget, { calAccuracy: 0, uncertain: 0 })
      } catch {
        /* ignore */
      }
      setStatus(runId, 'completed', 'report')
      emit(rec, 'report', 'Stopped on budget; partial report written.', 'warn')
      return
    }
    const msg = e instanceof Error ? e.message : String(e)
    setStatus(runId, 'failed', rec.summary.currentStage)
    emit(rec, rec.summary.currentStage, msg, 'error')
  }
}

function waitFor(rec: RunRecord, kind: 'answers' | 'approval') {
  return new Promise<void>((resolve) => {
    rec.waiters[kind] = resolve
  })
}

function waitForResume(rec: RunRecord) {
  return new Promise<'narrow' | 'abort'>((resolve) => {
    rec.waiters.resume = resolve
  })
}

export function resumeAnswers(runId: string) {
  getRun(runId).waiters.answers?.()
}
export function resumeApproval(runId: string) {
  getRun(runId).waiters.approval?.()
}
export function resumeBlocked(runId: string, action: 'narrow' | 'abort') {
  getRun(runId).waiters.resume?.(action)
}

export function createQueuedRun(opts: {
  name?: string
  brief: string
  files: { originalname: string; buffer: Buffer }[]
  options: RunOptions
  isDemo?: boolean
  clientId?: string
}) {
  const runId = id('run')
  const dir = runDir(runId)
  const docs = path.join(dir, 'docs')
  for (const f of opts.files) {
    const stored = safeStoredName(f.originalname)
    fs.writeFileSync(path.join(docs, stored), f.buffer)
  }
  const rec: RunRecord = {
    clientId: opts.clientId,
    summary: {
      id: runId,
      name: opts.name ?? opts.brief.slice(0, 60),
      brief: opts.brief,
      status: 'queued',
      currentStage: 'intake',
      createdAt: new Date().toISOString(),
      isDemo: Boolean(opts.isDemo),
    },
    options: {
      ...opts.options,
      budgetTokens: Math.min(opts.options.budgetTokens, config.maxBudgetTokens),
      budgetSeconds: Math.min(opts.options.budgetSeconds, config.maxBudgetSeconds),
    },
    docs: [],
    chunks: [],
    questions: [],
    agents: [],
    evals: [],
    results: [],
    iterations: [],
    events: [],
    waiters: {},
  }
  putRun(rec)
  startRunJob(runId, docs)
  return runId
}
