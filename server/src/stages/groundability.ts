import { z } from 'zod'
import { writeJson } from '../artifacts.js'
import { LIMITS, ingestCaps } from '../config.js'
import type { RunRecord } from '../db/store.js'
import type { RunBudget } from '../llm/budget.js'
import { generateJson } from '../llm/generateJson.js'
import { hybridSearch } from '../retrieval/hybrid.js'
import type { GroundabilityItem, GroundabilityReport, Topic } from '../types.js'
import { lexicalOverlap } from '../util/text.js'

const LlmG = z.object({ supported: z.boolean(), partial: z.boolean().optional(), reason: z.string() })

export async function assessGroundability(rec: RunRecord, budget: RunBudget): Promise<GroundabilityReport> {
  const req = rec.requirements!
  const items: GroundabilityItem[] = []
  for (const topic of req.mustAnswer) {
    items.push(await scoreTopic(rec, topic, budget))
  }
  const unsupported = items.filter((i) => i.status === 'unsupported')
  const ratio = items.length ? unsupported.length / items.length : 0
  let verdict: GroundabilityReport['verdict'] = 'ok'
  if (unsupported.length) verdict = 'warn'
  if (ratio > LIMITS.groundabilityBlockRatio) verdict = 'blocked'

  for (const it of items) {
    if (it.status === 'unsupported') {
      it.decision = verdict === 'blocked' ? 'dropped' : 'moved_to_refuse'
      if (it.decision === 'moved_to_refuse') {
        req.mustRefuse.push({ id: `gap-${items.indexOf(it)}`, text: it.topic })
      }
    } else it.decision = 'keep'
  }

  const summary =
    verdict === 'blocked'
      ? `Blocked: ${unsupported.length}/${items.length} must-answer topics are unsupported. ForgeAI will not generate an agent that would have to guess.`
      : verdict === 'warn'
        ? `Warn: ${unsupported.length} topic(s) unsupported and moved to refusals.`
        : 'All must-answer topics have support in the corpus.'

  const report: GroundabilityReport = { verdict, summary, items }
  rec.groundability = report
  rec.requirements = req
  writeJson(rec.summary.id, 'groundability.json', report)
  writeJson(rec.summary.id, 'requirements.json', req)
  return report
}

async function scoreTopic(rec: RunRecord, topic: Topic, budget: RunBudget): Promise<GroundabilityItem> {
  const hits = await hybridSearch(topic.text, rec.chunks, {
    topK: 6,
    alpha: 0.5,
    minScore: 0,
    mode: 'hybrid',
    runId: rec.summary.id,
    budget,
    candidatePool: ingestCaps(rec.options.profile ?? 'review').candidatePool,
  })
  const evidence = hits.slice(0, 3).map((h) => ({ doc: h.chunk.filename, snippet: h.chunk.text.slice(0, 280) }))
  const best = hits[0]?.score ?? 0
  const lex = Math.max(0, ...hits.map((h) => lexicalOverlap(topic.text, h.chunk.text)))
  const detOk = best >= LIMITS.retrievalScoreThreshold && lex >= LIMITS.lexicalOverlapThreshold
  let llmYes = false
  let reason = ''
  try {
    const { data } = await generateJson(
      'groundability_llm',
      { topic: topic.text, evidence: evidence.map((e) => `${e.doc}: ${e.snippet}`).join('\n') || 'empty evidence' },
      LlmG,
      { runId: rec.summary.id, stage: 'groundability', budget },
    )
    llmYes = data.supported
    reason = data.reason
  } catch (e) {
    reason = e instanceof Error ? e.message : 'llm failed'
  }
  // Deterministic veto: unsupported if det fails even if LLM says yes.
  let status: GroundabilityItem['status'] = 'unsupported'
  if (detOk && llmYes) status = 'supported'
  else if (detOk || (lex > 0.08 && best > 0.15)) status = 'partial'
  else status = 'unsupported'
  if (!detOk && llmYes) reason += ' LLM said supported; deterministic check vetoed it.'
  return {
    topic: topic.text,
    status,
    score: Math.max(best, lex),
    evidence,
    decision: 'keep',
    note: reason || `det score=${best.toFixed(2)} lex=${lex.toFixed(2)}`,
  }
}

export function applyNarrow(rec: RunRecord) {
  if (!rec.groundability || !rec.requirements) return
  rec.requirements.mustAnswer = rec.requirements.mustAnswer.filter((t) =>
    rec.groundability!.items.some((i) => i.topic === t.text && i.status !== 'unsupported'),
  )
  rec.groundability.verdict = rec.groundability.items.some((i) => i.status === 'partial') ? 'warn' : 'ok'
  rec.groundability.summary = 'Scope narrowed to supported/partial topics. Unsupported topics dropped.'
  rec.requirements.assumptions.push('ASSUMPTION: unsupported topics were dropped after a blocked groundability verdict.')
}
