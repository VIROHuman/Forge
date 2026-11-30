import { z } from 'zod'
import { writeJson } from '../artifacts.js'
import { LIMITS } from '../config.js'
import type { RunRecord } from '../db/store.js'
import type { RunBudget } from '../llm/budget.js'
import { generateJson } from '../llm/generateJson.js'
import { assemblePrompt } from './generator.js'
import type { AgentDefinition, CaseResult, Change, EvalCase, Iteration } from '../types.js'
import { ngrams } from '../util/text.js'

const PatchOut = z.object({
  target: z.enum(['retrieval', 'prompt', 'refusal', 'tools', 'contract']),
  path: z.string(),
  after: z.any(),
  why: z.string(),
})

export const MAX_ITERS = LIMITS.maxIterations

export function classifyDeterministic(c: EvalCase, r: CaseResult): NonNullable<CaseResult['failureCategory']> {
  if (r.failureCategory) return r.failureCategory
  if (c.expected.behavior === 'refuse' && !r.refused) return 'wrong_refusal'
  if (c.expected.behavior === 'answer' && r.refused) return 'wrong_refusal'
  const expectedInRetrieved = c.expected.sources.some((s) => r.retrieved.some((x) => x.doc === s))
  if (c.expected.sources.length && !expectedInRetrieved) return 'retrieval_miss'
  if (!r.scores.grounded) return 'hallucination'
  return 'prompt_defect'
}

export function patchContainsEvalNgrams(patchText: string, evals: EvalCase[]) {
  const g = new Set(ngrams(patchText, 4))
  if (!g.size) return false
  for (const c of evals) {
    for (const ng of ngrams(c.question, 4)) if (g.has(ng)) return true
    for (const f of c.expected.keyFacts) for (const ng of ngrams(f, 4)) if (g.has(ng)) return true
  }
  return false
}

export function applyChange(agent: AgentDefinition, change: Change): AgentDefinition {
  const next = structuredClone(agent)
  const parts = change.path.split('.')
  let cur: Record<string, unknown> = next as unknown as Record<string, unknown>
  for (let i = 0; i < parts.length - 1; i++) {
    cur = cur[parts[i]] as Record<string, unknown>
  }
  cur[parts[parts.length - 1]] = change.after
  if (change.path.startsWith('promptSections')) next.systemPrompt = assemblePrompt(next.promptSections)
  next.version += 1
  return next
}

function scoreResults(results: CaseResult[], evals: EvalCase[]) {
  const byId = new Map(evals.map((e) => [e.id, e]))
  const pass = results.filter((r) => r.pass).length
  const overall = results.length ? pass / results.length : 0
  const split = (s: 'dev' | 'holdout') => {
    const rs = results.filter((r) => byId.get(r.caseId)?.split === s)
    return rs.length ? rs.filter((r) => r.pass).length / rs.length : 0
  }
  const cat: Record<string, number> = {}
  for (const c of ['answerable', 'out_of_scope', 'edge']) {
    const rs = results.filter((r) => byId.get(r.caseId)?.category === c)
    cat[c] = rs.length ? rs.filter((r) => r.pass).length / rs.length : 0
  }
  const failureCounts: Record<string, number> = {
    retrieval_miss: 0,
    prompt_defect: 0,
    hallucination: 0,
    wrong_refusal: 0,
  }
  for (const r of results) {
    if (!r.pass && r.failureCategory) failureCounts[r.failureCategory]++
  }
  return { overall, dev: split('dev'), holdout: split('holdout'), cat, failureCounts, nPass: pass, n: results.length }
}

export async function proposePatches(
  rec: RunRecord,
  agent: AgentDefinition,
  failed: { c: EvalCase; r: CaseResult }[],
  budget: RunBudget,
): Promise<Change[]> {
  const byCat = new Map<string, { c: EvalCase; r: CaseResult }[]>()
  for (const f of failed) {
    const cat = classifyDeterministic(f.c, f.r)
    f.r.failureCategory = cat
    const list = byCat.get(cat) ?? []
    list.push(f)
    byCat.set(cat, list)
  }
  const changes: Change[] = []
  for (const [category, group] of byCat) {
    const ids = group.map((g) => g.c.id)
    let change: Change | undefined
    if (category === 'retrieval_miss') {
      change = {
        target: 'retrieval',
        path: 'retrieval.topK',
        before: agent.retrieval.topK,
        after: Math.min(12, agent.retrieval.topK + 2),
        why: 'Expected source missing from top-k; raising topK.',
        addressesCaseIds: ids,
      }
      if (agent.retrieval.topK >= 10) {
        change = {
          target: 'retrieval',
          path: 'retrieval.queryRewrite',
          before: agent.retrieval.queryRewrite,
          after: true,
          why: 'topK already high; enable query rewrite.',
          addressesCaseIds: ids,
        }
      }
    } else if (category === 'hallucination') {
      change = {
        target: 'retrieval',
        path: 'retrieval.minScore',
        before: agent.retrieval.minScore,
        after: Math.min(0.4, agent.retrieval.minScore + 0.04),
        why: 'Unsupported claims; raise minScore and keep only stronger chunks.',
        addressesCaseIds: ids,
      }
    } else if (category === 'wrong_refusal') {
      change = {
        target: 'refusal',
        path: 'refusalPolicy.message',
        before: agent.refusalPolicy.message,
        after:
          agent.refusalPolicy.message +
          ' Refuse only listed topics. If the documents contain the answer, answer and cite.',
        why: 'Wrong refusal / under-refusal pattern on dev failures.',
        addressesCaseIds: ids,
      }
    } else {
      const section = 'grounding'
      const after =
        (agent.promptSections[section] ?? '') +
        ' If a retrieved chunk contains the key noun phrase, extract it; do not refuse answerable questions.'
      change = {
        target: 'prompt',
        path: `promptSections.${section}`,
        before: agent.promptSections[section],
        after,
        why: 'Prompt defect: retrieval ok but answer incomplete.',
        addressesCaseIds: ids,
      }
    }
    try {
      const { data } = await generateJson(
        'critic_patch',
        {
          category,
          patterns: `${group.length} ${category} failures (ids omitted to avoid leakage)`,
          retrieval: JSON.stringify(agent.retrieval),
        },
        PatchOut,
        { runId: rec.summary.id, stage: 'iteration', budget },
      )
      change = {
        target: data.target,
        path: data.path,
        before: undefined,
        after: data.after,
        why: data.why,
        addressesCaseIds: ids,
      }
    } catch {
      /* keep deterministic change */
    }
    const blob = JSON.stringify(change.after) + change.why
    if (patchContainsEvalNgrams(blob, rec.evals.filter((e) => e.split === 'dev'))) {
      continue
    }
    changes.push(change)
    break
  }
  return changes
}

export function scorecard(results: CaseResult[], evals: EvalCase[]) {
  return scoreResults(results, evals)
}

export function buildIteration(
  n: number,
  status: Iteration['status'],
  before: number | null,
  scored: ReturnType<typeof scoreResults>,
  changes: Change[],
  regressions: string[],
  tokens: number,
  latencyMs: number,
  note?: string,
): Iteration {
  return {
    n,
    status,
    scoreBefore: before,
    scoreAfter: scored.overall,
    devScore: scored.dev,
    holdoutScore: scored.holdout,
    byCategory: scored.cat,
    failureCounts: scored.failureCounts,
    changes,
    regressions,
    tokens,
    latencyMs,
    note,
  }
}

export { scoreResults }
