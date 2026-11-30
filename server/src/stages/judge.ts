import { z } from 'zod'
import { config, ingestCaps } from '../config.js'
import type { RunRecord } from '../db/store.js'
import type { RunBudget } from '../llm/budget.js'
import { generateJson } from '../llm/generateJson.js'
import { runAgent } from '../runner/agentRunner.js'
import type { AgentDefinition, CaseResult, EvalCase } from '../types.js'
import { fuzzyIncludes, tokens } from '../util/text.js'
import { pLimit } from '../util/plimit.js'
import { buildProgress } from '../progress.js'
import { emit } from '../events.js'
import { persistRun } from '../db/store.js'
import { throwIfStopped } from '../events.js'

const Residual = z.object({ correct: z.boolean(), grounded: z.boolean(), notes: z.string() })

const REFUSE_RE = /\b(i (can'?t|cannot|won'?t)|out of scope|not in the (documents|corpus)|do not have)\b/i

export function deterministicRefusal(answer: string, refusedFlag: boolean) {
  return refusedFlag || REFUSE_RE.test(answer)
}

export function keyFactRecall(answer: string, facts: string[]) {
  if (!facts.length) return 1
  let hit = 0
  for (const f of facts) if (fuzzyIncludes(answer, f) || tokens(f).every((t) => answer.toLowerCase().includes(t))) hit++
  return hit / facts.length
}

export function citationValid(
  citations: { source: string; quote: string }[],
  retrieved: { doc: string; text?: string; chunkId?: string }[],
  expectedSources: string[],
) {
  if (!citations.length) return false
  return citations.every((c) => {
    const srcOk = expectedSources.includes(c.source) || retrieved.some((r) => r.doc === c.source)
    const spanOk = retrieved.some((r) => r.doc === c.source && (!c.quote || fuzzyIncludes(r.text ?? '', c.quote)))
    return srcOk && (spanOk || !retrieved.length)
  })
}

export async function judgeCase(
  rec: RunRecord,
  agent: AgentDefinition,
  c: EvalCase,
  iteration: number,
  budget: RunBudget,
  docsDir: string,
): Promise<CaseResult> {
  const resp = await runAgent({
    agent,
    message: c.question,
    chunks: rec.chunks,
    docsDir,
    sessionId: `eval-${c.id}`,
    runId: rec.summary.id,
    budget,
    candidatePool: ingestCaps(rec.options.profile ?? 'review').candidatePool,
  })
  const refused = deterministicRefusal(resp.answer, resp.refused)
  const recall = keyFactRecall(resp.answer, c.expected.keyFacts)
  const citesOk =
    c.expected.behavior === 'refuse'
      ? true
      : citationValid(resp.citations, resp.trace.retrieved, c.expected.sources)
  const retrievedExpected =
    c.expected.sources.length === 0 ||
    c.expected.sources.some((s) => resp.trace.retrieved.some((r) => r.doc === s))

  let refusalCorrect: boolean | null = null
  if (c.expected.behavior === 'refuse') refusalCorrect = refused
  else if (c.expected.behavior === 'answer') refusalCorrect = !refused

  const detGrounded = c.expected.behavior === 'refuse' ? refused : recall >= 0.5 && retrievedExpected
  let llmCorrect: boolean | undefined
  let llmGrounded: boolean | undefined
  let notes = ''
  let uncertain = false
  const residualNeeded = c.expected.behavior !== 'refuse' && detGrounded
  let scoringMode: CaseResult['scoringMode'] = 'llm'
  if (residualNeeded) {
    const samples: boolean[] = []
    const sampleN = detGrounded && citesOk && recall >= 0.8 ? 1 : 2
    for (let i = 0; i < sampleN; i++) {
      try {
        const { data } = await generateJson(
          'judge_residual',
          {
            question: c.question,
            behavior: c.expected.behavior,
            facts: c.expected.keyFacts.join('; '),
            evidence: c.expected.evidence.map((e) => `${e.doc}: ${e.quote}`).join('\n'),
            answer: resp.answer.slice(0, 1500),
            refused: String(refused),
          },
          Residual,
          { runId: rec.summary.id, stage: 'baseline', budget, model: config.judgeModel, role: 'judge', temperature: 0 },
        )
        samples.push(data.correct && data.grounded)
        llmCorrect = data.correct
        llmGrounded = data.grounded
        notes = data.notes
      } catch {
        samples.push(detGrounded)
        scoringMode = 'deterministic_only'
        rec.judgeFallback = true
      }
    }
    if (samples.length === 2 && samples[0] !== samples[1]) uncertain = true
  }

  const grounded = detGrounded && (llmGrounded ?? true)
  const correct = (llmCorrect ?? detGrounded) && (c.expected.behavior !== 'answer' || recall >= 0.5)
  // Deterministic veto
  const passCore =
    c.expected.behavior === 'refuse'
      ? Boolean(refusalCorrect)
      : Boolean(refusalCorrect !== false) && recall >= 0.45 && (citesOk || c.expected.behavior === 'clarify_or_assume')
  const pass = passCore && !(!detGrounded && (llmCorrect ?? false))
  const finalPass = detGrounded ? pass && (uncertain ? passCore : pass) : false
  const ok = c.expected.behavior === 'refuse' ? Boolean(refusalCorrect) : finalPass || (passCore && detGrounded)

  let failureCategory: CaseResult['failureCategory']
  if (!ok) {
    if (c.expected.behavior === 'answer' && refused) failureCategory = 'wrong_refusal'
    else if (c.expected.behavior === 'refuse' && !refused) failureCategory = 'wrong_refusal'
    else if (!retrievedExpected && c.expected.sources.length) failureCategory = 'retrieval_miss'
    else if (recall < 0.45 && !refused) failureCategory = 'hallucination'
    else failureCategory = 'prompt_defect'
  }

  if (resp.answer.length > 1200 && ok) notes += ' Length-normalization: verbose but not scored higher.'

  const result: CaseResult = {
    caseId: c.id,
    iteration,
    answer: resp.answer,
    refused,
    citations: resp.citations,
    retrieved: resp.trace.retrieved.map((r) => ({ doc: r.doc, chunkId: r.chunkId, score: r.score })),
    toolCalls: resp.trace.toolCalls,
    scores: {
      grounded: detGrounded,
      correct: ok,
      refusalCorrect,
      citationValid: citesOk,
      keyFactRecall: recall,
    },
    pass: ok,
    failureCategory,
    judgeNotes: notes || (ok ? 'Deterministic checks passed.' : 'Failed deterministic checks (veto).'),
    judgeUncertain: uncertain,
    scoringMode,
  }
  if (!ok && c.expected.behavior === 'answer' && c.expected.evidence.length) {
    const gold = c.expected.evidence.map((e) => `${e.doc}: ${e.quote}`).join('\n')
    const oracle = await runAgent({
      agent,
      message: c.question,
      chunks: rec.chunks,
      docsDir,
      sessionId: `oracle-${c.id}`,
      extraContext: gold,
      runId: rec.summary.id,
      budget,
    })
    const oracleOk =
      keyFactRecall(oracle.answer, c.expected.keyFacts) >= 0.45 && !deterministicRefusal(oracle.answer, oracle.refused)
    result.oracleProbe = oracleOk ? 'pass' : 'fail'
    if (oracleOk) result.failureCategory = 'retrieval_miss'
    else if (result.failureCategory === 'retrieval_miss') result.failureCategory = 'prompt_defect'
  }
  if (c.expected.behavior === 'answer') {
    const closed = await runAgent({
      agent,
      message: c.question,
      chunks: rec.chunks,
      docsDir,
      sessionId: `closed-${c.id}`,
      skipRetrieval: true,
    })
    const closedOk = keyFactRecall(closed.answer, c.expected.keyFacts) >= 0.6 && !closed.refused
    result.closedBookProbe = closedOk ? 'pass' : 'fail'
    result.leaky = closedOk
  }
  return result
}

export async function evalAgent(
  rec: RunRecord,
  agent: AgentDefinition,
  iteration: number,
  budget: RunBudget,
  docsDir: string,
  subset?: EvalCase[],
) {
  const cases = subset ?? rec.evals
  rec.checkpoint = rec.checkpoint ?? { scored: [] }
  const limit = pLimit(config.evalConcurrency)
  const latencies: number[] = []
  const tally = { pass: 0, fail: 0, uncertain: 0 }
  const results: CaseResult[] = rec.results.filter((r) => r.iteration === iteration)
  const pending = cases.filter((c) => !rec.checkpoint!.scored.includes(`${iteration}:${c.id}`))
  await Promise.all(
    pending.map((c, idx) =>
      limit(async () => {
        throwIfStopped(rec)
        const t0 = Date.now()
        const r = await judgeCase(rec, agent, c, iteration, budget, docsDir)
        latencies.push(Date.now() - t0)
        rec.checkpoint!.scored.push(`${iteration}:${c.id}`)
        results.push(r)
        rec.results = rec.results.filter((x) => !(x.iteration === iteration && x.caseId === c.id)).concat(r)
        if (r.pass) tally.pass++
        else tally.fail++
        if (r.judgeUncertain) tally.uncertain++
        const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length
        const remaining = pending.length - (idx + 1)
        buildProgress(rec, {
          currentActivity: `Judging case ${results.length} of ${cases.length}: ${c.question.slice(0, 48)}`,
          stageProgress: { done: rec.checkpoint!.scored.filter((s) => s.startsWith(`${iteration}:`)).length, total: cases.length, unit: 'cases' },
          liveTally: { ...tally },
          etaSeconds: latencies.length >= 2 ? Math.round((avg * remaining) / 1000) : null,
        })
        emit(rec, iteration === 0 ? 'baseline' : 'iteration', `Case ${c.id} ${r.pass ? 'pass' : 'fail'}`, r.pass ? 'info' : 'warn', r, 'stage_progress')
        persistRun(rec)
      }),
    ),
  )
  return rec.results.filter((r) => r.iteration === iteration)
}
