import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { runDir, writeJson } from './artifacts.js'
import { LIMITS, config, evalMinFor, maxItersFor } from './config.js'
import { safeStoredName } from './security/upload.js'
import { getRun, persistRun, putRun, setStatus, type RunRecord } from './db/store.js'
import { BudgetExceeded, RunBudget } from './llm/budget.js'
import { Cancelled, Paused, emit, running, throwIfStopped } from './events.js'
import { applyNarrow, assessGroundability } from './stages/groundability.js'
import { generateAgent } from './stages/generator.js'
import { generateEvalSet } from './stages/evalgen.js'
import { buildRequirements, generateQuestions, ingestFolder } from './stages/intake.js'
import { evalAgent } from './stages/judge.js'
import { runJudgeCalibration } from './stages/judgeCalibration.js'
import { applyChange, buildIteration, proposePatches, scoreResults } from './stages/optimizer.js'
import { writeReport } from './stages/report.js'
import { runTournament } from './stages/tournament.js'
import { cancelJobsForRun, enqueueJob, jobForRun } from './jobs/queue.js'
import { buildProgress } from './progress.js'
import type { AgentDefinition, RunOptions } from './types.js'
import { id } from './util/text.js'

function gitCommit() {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return 'unknown'
  }
}

function ensureAbort(rec: RunRecord) {
  rec.abort ??= new AbortController()
  if (rec.killRequested || rec.summary.status === 'cancelled' || rec.summary.status === 'failed') rec.abort.abort()
}

function freezeElapsed(rec: RunRecord) {
  rec.elapsedFrozen = rec.budget?.freeze() ?? rec.progress?.elapsedSeconds ?? 0
}

function haltRun(rec: RunRecord, status: 'failed' | 'cancelled', message: string) {
  rec.killRequested = true
  rec.userPaused = false
  rec.abort?.abort()
  freezeElapsed(rec)
  void cancelJobsForRun(rec.summary.id)
  setStatus(rec.summary.id, status, rec.summary.currentStage)
  emit(rec, rec.summary.currentStage, message, status === 'failed' ? 'error' : 'warn', undefined, 'run_status')
}

function saveCheckpoint(rec: RunRecord) {
  rec.checkpoint = rec.checkpoint ?? { scored: [] }
  persistRun(rec)
}

async function writeWhateverReport(rec: RunRecord, budget: RunBudget, why: string) {
  try {
    writeReport(rec, budget, { calAccuracy: 0, uncertain: 0, degradedReason: why })
  } catch {
    rec.report = rec.report ?? {
      runId: rec.summary.id,
      markdown: `# Partial report\n\n${why}\nStage: ${rec.summary.currentStage}\n`,
      finalScore: rec.summary.finalScore ?? 0,
      ci95: [0, 0],
      iterations: rec.iterations,
      stillFailing: [],
      judgeCalibration: { accuracy: 0, uncertainCases: 0 },
      budget: budget.snapshot(),
      suspicionFlags: [why],
    }
    writeJson(rec.summary.id, 'report.json', rec.report)
  }
}

export async function executeRun(runId: string, docsFolder: string): Promise<'paused' | 'done'> {
  const rec = getRun(runId)
  rec.docsFolder = docsFolder
  ensureAbort(rec)
  rec.checkpoint = rec.checkpoint ?? { scored: [] }
  rec.budget ??= new RunBudget(rec.options.budgetTokens, rec.options.budgetSeconds)
  const budget = rec.budget
  budget.resumeClock()
  const maxIters = maxItersFor(rec.options.profile ?? 'review')

  try {
    throwIfStopped(rec)
    if (!rec.checkpoint.ingestDone) {
      setStatus(runId, 'running', 'intake')
      running(rec, 'intake', 'Parsing documents (no embeddings yet)')
      buildProgress(rec, { currentActivity: 'Parsing documents', stageProgress: { done: 0, total: 1, unit: 'docs' } })
      await ingestFolder(rec, docsFolder, budget)
      rec.checkpoint.ingestDone = true
      saveCheckpoint(rec)
      emit(rec, 'intake', `Parsed ${rec.docs.length} documents, ${rec.chunks.length} chunks. Embeddings on retrieve.`, 'info', undefined, 'stage_completed')
    }

    throwIfStopped(rec)
    if (!rec.checkpoint.questionsDone) {
      running(rec, 'clarify', 'Drafting clarifying questions')
      await generateQuestions(rec, budget)
      rec.checkpoint.questionsDone = true
      saveCheckpoint(rec)
    }

    if (!rec.checkpoint.requirementsDone) {
      if (rec.options.unattended) {
        emit(rec, 'clarify', 'Unattended: auto-answering with labelled assumptions.', 'warn')
        await buildRequirements(rec, { useDefaults: true }, budget)
        rec.checkpoint.requirementsDone = true
        saveCheckpoint(rec)
      } else if (!rec.requirements) {
        setStatus(runId, 'awaiting_answers', 'clarify')
        emit(rec, 'clarify', `Paused for ${rec.questions.length} questions (cap ${LIMITS.maxQuestions}).`, 'warn', undefined, 'run_status')
        budget.pauseClock()
        buildProgress(rec, { currentActivity: 'Waiting for answers' })
        persistRun(rec)
        return 'paused'
      } else {
        rec.checkpoint.requirementsDone = true
        saveCheckpoint(rec)
      }
    }

    running(rec, 'requirements', 'Requirements ready')
    if (rec.options.humanCheckpoint && !rec.options.unattended && !rec.checkpoint.approved && !rec.checkpoint.groundabilityDone) {
      rec.checkpoint.approved = false
      setStatus(runId, 'awaiting_approval', 'requirements')
      emit(rec, 'requirements', 'Human checkpoint: review requirements before generation.', 'warn', undefined, 'run_status')
      budget.pauseClock()
      persistRun(rec)
      return 'paused'
    }

    throwIfStopped(rec)
    if (!rec.checkpoint.groundabilityDone) {
      running(rec, 'groundability', 'Checking groundability')
      const g = await assessGroundability(rec, budget)
      emit(rec, 'groundability', g.summary, g.verdict === 'ok' ? 'info' : g.verdict === 'blocked' ? 'error' : 'warn')
      if (g.verdict === 'blocked' && !rec.checkpoint.narrowed) {
        if (rec.options.unattended) {
          applyNarrow(rec)
          rec.checkpoint.narrowed = true
          emit(rec, 'groundability', 'Unattended: auto-narrowed scope after block.', 'warn')
        } else {
          setStatus(runId, 'blocked', 'groundability')
          budget.pauseClock()
          persistRun(rec)
          return 'paused'
        }
      }
      rec.checkpoint.groundabilityDone = true
      saveCheckpoint(rec)
    }

    throwIfStopped(rec)
    if (!rec.checkpoint.generationDone) {
      running(rec, 'generation', 'Generating agent definition')
      await generateAgent(rec, budget, 1)
      rec.checkpoint.generationDone = true
      saveCheckpoint(rec)
      emit(rec, 'generation', `Attached tools: ${rec.agents.at(-1)!.tools.map((t) => t.name).join(', ') || 'none'}.`)
    }

    let agent = rec.agents.at(-1)!
    throwIfStopped(rec)
    if (!rec.checkpoint.evalgenDone) {
      running(rec, 'evalgen', 'Generating eval set')
      await generateEvalSet(rec, budget)
      rec.checkpoint.evalgenDone = true
      saveCheckpoint(rec)
      emit(rec, 'evalgen', `${rec.evals.length} validated cases (min ${evalMinFor(rec.options.profile ?? 'review')}).`)
    }

    let tournament
    if (rec.options.tournament && !rec.checkpoint.tournamentDone) {
      const t = await runTournament(rec, agent, budget, path.join(runDir(runId), 'docs'))
      agent = t.agent
      tournament = t.tournament
      rec.agents[rec.agents.length - 1] = agent
      writeJson(runId, 'agent.v1.json', agent)
      rec.checkpoint.tournamentDone = true
      saveCheckpoint(rec)
    }

    const cal = runJudgeCalibration(rec)
    if (cal.warn) emit(rec, 'baseline', `Judge calibration ${cal.accuracy} is below threshold.`, 'warn')

    const docsDir = path.join(runDir(runId), 'docs')
    if (!rec.checkpoint.baselineDone) {
      running(rec, 'baseline', 'Scoring baseline')
      const t0 = Date.now()
      const tokensBefore = budget.tokens
      const results = await evalAgent(rec, agent, 0, budget, docsDir)
      rec.results = rec.results.filter((r) => r.iteration !== 0).concat(results)
      writeJson(runId, 'case_results/iter-0.jsonl', results)
      const scored0 = scoreResults(results, rec.evals)
      rec.iterations = rec.iterations.filter((i) => i.n !== 0)
      rec.iterations.unshift(
        buildIteration(0, 'baseline', null, scored0, [], [], budget.tokens - tokensBefore, Date.now() - t0, 'Baseline'),
      )
      writeJson(runId, 'iterations/iter-0(baseline).json', rec.iterations[0])
      rec.summary.baselineScore = scored0.overall
      rec.checkpoint.baselineDone = true
      rec.checkpoint.iterationN = 0
      saveCheckpoint(rec)
      emit(
        rec,
        'baseline',
        `Baseline ${(scored0.overall * 100).toFixed(1)}% (dev ${(scored0.dev * 100).toFixed(1)}%, holdout ${(scored0.holdout * 100).toFixed(1)}%).`,
        'info',
        undefined,
        'stage_completed',
      )
    }

    let current = rec.agents.at(-1)!
    for (let n = 1; n <= maxIters; n++) {
      throwIfStopped(rec)
      if ((rec.checkpoint.iterationN ?? 0) >= n) continue
      running(rec, 'iteration', `Optimizer iteration ${n}`)
      const last = rec.results.filter((r) => r.iteration === n - 1)
      const failed = rec.evals
        .filter((e) => e.split === 'dev')
        .map((c) => ({ c, r: last.find((x) => x.caseId === c.id)! }))
        .filter((x) => x.r && !x.r.pass)
      if (!failed.length) {
        emit(rec, 'iteration', 'No dev failures; stopping.')
        rec.checkpoint.iterationN = maxIters
        saveCheckpoint(rec)
        break
      }
      const startTok = budget.tokens
      const startT = Date.now()
      let patches
      try {
        patches = await proposePatches(rec, current, failed, budget)
      } catch {
        patches = []
      }
      if (!patches.length) {
        emit(rec, 'iteration', 'No valid patch after attempts. Stopping.', 'warn')
        rec.checkpoint.iterationN = maxIters
        saveCheckpoint(rec)
        break
      }
      let next: AgentDefinition = current
      for (const ch of patches) next = applyChange(next, ch)
      const newResults = await evalAgent(rec, next, n, budget, docsDir)
      rec.results = rec.results.filter((r) => r.iteration !== n).concat(newResults)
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
        emit(rec, 'iteration', 'Early stop: gain below epsilon.', 'warn')
        budget.stoppedEarly = true
        budget.reason = 'iteration no longer paying for itself'
        rec.checkpoint.iterationN = maxIters
        saveCheckpoint(rec)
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
      rec.checkpoint.iterationN = n
      saveCheckpoint(rec)
    }

    throwIfStopped(rec)
    running(rec, 'report', 'Writing report')
    const uncertain = rec.results.filter((r) => r.iteration === rec.iterations.at(-1)?.n && r.judgeUncertain).length
    writeReport(rec, budget, { tournament, calAccuracy: cal.accuracy, uncertain })
    rec.checkpoint.reportDone = true
    freezeElapsed(rec)
    setStatus(runId, 'completed', 'report')
    buildProgress(rec, { currentActivity: 'Completed', stageProgress: { done: 1, total: 1, unit: 'steps' } })
    emit(rec, 'report', `Completed. Final score ${((rec.summary.finalScore ?? 0) * 100).toFixed(1)}%.`, 'info', undefined, 'run_status')
    persistRun(rec)
    return 'done'
  } catch (e) {
    if (e instanceof Paused || rec.userPaused || rec.summary.status === 'paused') {
      rec.userPaused = true
      freezeElapsed(rec)
      setStatus(runId, 'paused', rec.summary.currentStage)
      emit(rec, rec.summary.currentStage, 'Paused. Elapsed time is frozen until you resume.', 'warn', undefined, 'run_status')
      persistRun(rec)
      return 'paused'
    }
    if (e instanceof Cancelled || rec.killRequested) {
      freezeElapsed(rec)
      rec.abort?.abort()
      void cancelJobsForRun(runId)
      setStatus(runId, rec.summary.status === 'failed' ? 'failed' : 'cancelled', rec.summary.currentStage)
      emit(rec, rec.summary.currentStage, rec.summary.status === 'failed' ? 'Stopped after failure.' : 'Killed. All work stopped.', 'warn')
      await writeWhateverReport(rec, budget, `Stopped at ${rec.summary.currentStage}.`)
      persistRun(rec)
      return 'done'
    }
    if (e instanceof BudgetExceeded) {
      haltRun(rec, 'failed', e.message)
      await writeWhateverReport(rec, budget, e.message)
      persistRun(rec)
      return 'done'
    }
    const msg = e instanceof Error ? e.message : String(e)
    haltRun(rec, 'failed', msg)
    await writeWhateverReport(rec, budget, `Failed at ${rec.summary.currentStage}: ${msg}`)
    persistRun(rec)
    return 'done'
  }
}

export async function resumeRun(runId: string, priority = 10) {
  const rec = getRun(runId)
  if (rec.summary.status === 'failed' || rec.summary.status === 'cancelled' || rec.killRequested) return
  rec.userPaused = false
  rec.elapsedFrozen = undefined
  rec.budget?.resumeClock()
  rec.abort = new AbortController()
  const live = jobForRun(runId)
  if (live && (live.status === 'running' || live.status === 'leased')) {
    if (rec.summary.status === 'paused') setStatus(runId, 'running', rec.summary.currentStage)
    persistRun(rec)
    return
  }
  if (['awaiting_answers', 'awaiting_approval', 'blocked', 'queued', 'paused'].includes(rec.summary.status) || rec.summary.status === 'running') {
    if (rec.summary.status !== 'running') setStatus(runId, 'queued', rec.summary.currentStage)
  }
  await enqueueJob({ runId, kind: 'resume', priority, clientId: rec.clientId, stage: rec.summary.currentStage })
  void import('./jobs/worker.js').then((m) => m.startWorker())
}

export function pauseRun(runId: string) {
  const rec = getRun(runId)
  if (['completed', 'failed', 'cancelled'].includes(rec.summary.status)) return
  rec.userPaused = true
  freezeElapsed(rec)
  setStatus(runId, 'paused', rec.summary.currentStage)
  emit(rec, rec.summary.currentStage, 'Pause requested. The factory will stop after the current model call.', 'warn', undefined, 'run_status')
  persistRun(rec)
}

export function killRun(runId: string) {
  const rec = getRun(runId)
  haltRun(rec, 'cancelled', 'Kill requested. All processing stopped.')
  persistRun(rec)
}

export function resumeAnswers(runId: string) {
  getRun(runId).checkpoint = { ...(getRun(runId).checkpoint ?? { scored: [] }), requirementsDone: true }
  void resumeRun(runId, 20)
}
export function resumeApproval(runId: string) {
  const rec = getRun(runId)
  rec.checkpoint = { ...(rec.checkpoint ?? { scored: [] }), approved: true }
  persistRun(rec)
  void resumeRun(runId, 20)
}
export function resumeBlocked(runId: string, action: 'narrow' | 'abort') {
  const rec = getRun(runId)
  if (action === 'abort') {
    rec.abort?.abort()
    setStatus(runId, 'cancelled', 'groundability')
    return
  }
  applyNarrow(rec)
  rec.checkpoint = { ...(rec.checkpoint ?? { scored: [] }), narrowed: true, groundabilityDone: true }
  persistRun(rec)
  void resumeRun(runId, 20)
}

export function createQueuedRun(opts: {
  name?: string
  brief: string
  files: { originalname: string; buffer: Buffer }[]
  options: RunOptions
  isDemo?: boolean
  clientId?: string
  priority?: number
  kind?: 'run' | 'regression' | 'ingest'
}) {
  const runId = id('run')
  const dir = runDir(runId)
  const docs = path.join(dir, 'docs')
  fs.mkdirSync(docs, { recursive: true })
  for (const f of opts.files) {
    const stored = safeStoredName(f.originalname)
    const dest = path.join(docs, stored)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, f.buffer)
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
    checkpoint: { scored: [] },
    abort: new AbortController(),
    ingestionWarnings: [],
    runConfig: {
      profile: opts.options.profile ?? 'review',
      seeds: 0,
      temperatures: { judge: 0, classifier: 0 },
      models: {
        gen: config.genModelChain,
        judge: config.judgeModelChain,
        embed: config.embedModelChain,
      },
      limits: {
        llmConcurrency: config.llmConcurrency,
        evalConcurrency: config.evalConcurrency,
        lockMode: config.lockMode,
      },
      gitCommit: gitCommit(),
      env: { maxBudgetTokens: config.maxBudgetTokens, maxBudgetSeconds: config.maxBudgetSeconds },
    },
  }
  writeJson(runId, 'run_config.json', rec.runConfig)
  putRun(rec)
  buildProgress(rec, { currentActivity: 'Queued', stageProgress: { done: 0, total: 1, unit: 'steps' } })
  void enqueueJob({
    runId,
    kind: opts.kind ?? 'ingest',
    priority: opts.priority ?? 0,
    clientId: opts.clientId,
  })
  void import('./jobs/worker.js').then((m) => m.startWorker())
  return runId
}
