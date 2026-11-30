import { writeJson } from '../artifacts.js'
import type { RunRecord } from '../db/store.js'
import type { RunBudget } from '../llm/budget.js'
import { assemblePrompt, TOURNAMENT_STRATEGIES } from './generator.js'
import { evalAgent } from './judge.js'
import type { AgentDefinition } from '../types.js'

export async function runTournament(
  rec: RunRecord,
  base: AgentDefinition,
  budget: RunBudget,
  docsDir: string,
) {
  const slice = rec.evals.filter((e) => e.split === 'dev').slice(0, 8)
  const candidates: { name: string; score: number }[] = []
  let winner = base
  let best = -1
  for (const s of TOURNAMENT_STRATEGIES) {
    const sections = { ...base.promptSections, grounding: `${base.promptSections.grounding}\n${s.extra}` }
    const agent: AgentDefinition = {
      ...base,
      promptSections: sections,
      systemPrompt: assemblePrompt(sections),
    }
    const results = await evalAgent(rec, agent, -1, budget, docsDir, slice)
    const score = results.filter((r) => r.pass).length / Math.max(results.length, 1)
    candidates.push({ name: s.name, score })
    if (score > best) {
      best = score
      winner = { ...agent, version: base.version }
    }
  }
  // Pairwise consistency is implicit: we pick the max of independent pointwise scores, not a single pairwise order.
  const named = candidates.sort((a, b) => b.score - a.score)[0]?.name ?? TOURNAMENT_STRATEGIES[0].name
  const out = { candidates, winner: named }
  writeJson(rec.summary.id, 'prompt_tournament.json', out)
  rec.agents[rec.agents.length - 1] = winner
  return { tournament: out, agent: winner }
}
