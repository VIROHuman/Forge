import fs from 'node:fs'
import path from 'node:path'
import { writeJson, writeText } from '../artifacts.js'
import { config } from '../config.js'
import type { RunRecord } from '../db/store.js'
import type { RunBudget } from '../llm/budget.js'
import { llmLogs } from '../llm/generateJson.js'
import type { Report } from '../types.js'
import { wilson } from '../util/text.js'
import { scoreResults } from './optimizer.js'

export function suspicionChecks(rec: RunRecord): string[] {
  const flags: string[] = []
  const last = rec.results.filter((r) => r.iteration === rec.iterations.at(-1)?.n)
  if (last.length && last.every((r) => r.pass)) flags.push('Score is 100% on a small n; treat as suspicious, not proof.')
  if (last.length && last.every((r) => r.retrieved[0]?.score && r.retrieved[0].score > 0.99)) {
    flags.push('Retrieval is near top-1 on every case; eval set may be too easy.')
  }
  const ans = rec.evals.filter((e) => e.category === 'answerable')
  if (ans.length && ans.every((e) => e.question.length < 40)) flags.push('Answerable questions look short/easy.')
  const hold = rec.iterations.at(-1)
  if (hold && hold.devScore - hold.holdoutScore > 0.15) {
    flags.push(`Holdout trails dev by ${((hold.devScore - hold.holdoutScore) * 100).toFixed(0)} points — possible overfitting.`)
  }
  return flags
}

export function wilsonFor(results: { pass: boolean }[]): [number, number] {
  const n = results.length
  const k = results.filter((r) => r.pass).length
  return wilson(k, n)
}

function coverageMatrix(rec: RunRecord) {
  const lastN = rec.iterations.at(-1)?.n ?? 0
  const last = rec.results.filter((r) => r.iteration === lastN)
  const passOf = (ids: string[]) => {
    const rs = last.filter((r) => ids.includes(r.caseId))
    if (!rs.length) return { cases: 0, passRate: 0 }
    return { cases: rs.length, passRate: rs.filter((r) => r.pass).length / rs.length }
  }
  const topics = (rec.requirements?.mustAnswer ?? []).map((t) => {
    const ids = rec.evals.filter((e) => e.coversRequirement?.includes(t.id) || e.question.toLowerCase().includes(t.text.toLowerCase().slice(0, 18))).map((e) => e.id)
    return { topic: t.text, ...passOf(ids) }
  })
  const refusals = (rec.requirements?.mustRefuse ?? []).map((t) => {
    const ids = rec.evals.filter((e) => e.expected.behavior === 'refuse' && e.question.toLowerCase().includes(t.text.toLowerCase().slice(0, 12))).map((e) => e.id)
    return { item: t.text, ...passOf(ids.length ? ids : rec.evals.filter((e) => e.category === 'out_of_scope').map((e) => e.id)) }
  })
  const docs = rec.docs.map((d) => {
    const ids = rec.evals.filter((e) => e.expected.sources.includes(d.filename)).map((e) => e.id)
    return { doc: d.filename, ...passOf(ids) }
  })
  return { topics, refusals, docs }
}

export function writeReport(
  rec: RunRecord,
  budget: RunBudget,
  extras?: { tournament?: Report['tournament']; calAccuracy: number; uncertain: number; degradedReason?: string },
) {
  const lastIter = rec.iterations.at(-1)
  const lastResults = rec.results.filter((r) => r.iteration === (lastIter?.n ?? 0))
  const still = lastResults
    .filter((r) => !r.pass)
    .map((r) => ({
      caseId: r.caseId,
      category: r.failureCategory ?? 'unknown',
      why: r.judgeNotes,
    }))
  const flags = suspicionChecks(rec)
  const ci = wilsonFor(lastResults)
  let humanBaseline: Report['humanBaseline']
  const hb = path.join(config.demosDir, 'hr-policy', 'human_baseline.json')
  if (fs.existsSync(hb) && rec.summary.name.toLowerCase().includes('hr')) {
    try {
      const raw = JSON.parse(fs.readFileSync(hb, 'utf8')) as { humanScore: number; notes: string }
      humanBaseline = { humanScore: raw.humanScore, factoryScore: lastIter?.scoreAfter ?? 0, notes: raw.notes }
    } catch {
      /* ignore */
    }
  }

  const coverage = coverageMatrix(rec)
  const nextSteps = [
    rec.embedFallback ? 'Re-run with working embeddings for hybrid retrieval.' : '',
    rec.judgeFallback ? 'Re-run with a reachable judge model; current scores are deterministic-only.' : '',
    still.length ? 'Inspect remaining failures in the coverage matrix and top up weak topics.' : 'Add a larger holdout before treating this as production-ready.',
    'If budget allows, raise eval size and enable the prompt tournament.',
  ].filter(Boolean)
  const md = renderMarkdown(rec, lastIter?.scoreAfter ?? 0, ci, still, flags, budget, extras, coverage, nextSteps)
  const report: Report = {
    runId: rec.summary.id,
    markdown: md,
    finalScore: lastIter?.scoreAfter ?? 0,
    ci95: ci,
    iterations: rec.iterations,
    stillFailing: still,
    judgeCalibration: {
      accuracy: extras?.calAccuracy ?? 0,
      uncertainCases: extras?.uncertain ?? lastResults.filter((r) => r.judgeUncertain).length,
    },
    budget: budget.snapshot(),
    tournament: extras?.tournament,
    humanBaseline,
    suspicionFlags: flags,
    coverage,
    ingestionWarnings: rec.ingestionWarnings,
    nextSteps,
    runConfig: rec.runConfig,
  }
  rec.report = report
  rec.summary.finalScore = report.finalScore
  rec.summary.baselineScore = rec.iterations[0]?.scoreAfter
  writeJson(rec.summary.id, 'report.json', report)
  writeText(rec.summary.id, 'report.md', md)
  writeJson(rec.summary.id, 'scorecard.json', rec.iterations.map((i) => ({ n: i.n, overall: i.scoreAfter, dev: i.devScore, holdout: i.holdoutScore })))
  writeJson(rec.summary.id, 'agent.final.json', rec.agents.at(-1))
  const calls = llmLogs(rec.summary.id)
  writeText(rec.summary.id, 'llm_calls.jsonl', calls.map((c) => JSON.stringify(c)).join('\n') + (calls.length ? '\n' : ''))
  return report
}

function renderMarkdown(
  rec: RunRecord,
  score: number,
  ci: [number, number],
  still: { caseId: string; category: string; why: string }[],
  flags: string[],
  budget: RunBudget,
  extras?: { tournament?: Report['tournament']; calAccuracy: number; degradedReason?: string },
  coverage?: Report['coverage'],
  nextSteps?: string[],
) {
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`
  const lines: string[] = []
  lines.push(`# Quality report — ${rec.summary.name}`)
  lines.push('')
  lines.push(`**Final score:** ${pct(score)} (Wilson 95% CI ${pct(ci[0])}–${pct(ci[1])}; n is small).`)
  lines.push(`Models: generator \`${config.genModelChain}\`, judge \`${config.judgeModelChain}\`, embed \`${config.embedModelChain}\`.`)
  lines.push(`Stage reached: **${rec.summary.currentStage}** (${rec.summary.status}).`)
  if (extras?.degradedReason) lines.push(`Degraded: ${extras.degradedReason}`)
  if (rec.embedFallback) lines.push('Retrieval fell back to **BM25-only**.')
  else lines.push('Retrieval is **BM25-first**; embeddings are computed only for retrieved candidate chunks.')
  if (rec.judgeFallback) lines.push('Judge LLM was down; scores labelled **deterministic-only**.')
  lines.push('')
  if (rec.ingestionWarnings?.length) {
    lines.push('## Ingestion warnings')
    for (const w of rec.ingestionWarnings) lines.push(`- ${w}`)
    lines.push('')
  }
  lines.push('## Iterations')
  for (const it of rec.iterations) {
    lines.push(`- ${it.n === 0 ? 'Baseline' : `Iter ${it.n}`} **${it.status}**: ${pct(it.scoreAfter)} (dev ${pct(it.devScore)}, holdout ${pct(it.holdoutScore)})${it.note ? ` — ${it.note}` : ''}`)
  }
  lines.push('')
  lines.push('## What still fails and why')
  if (!still.length) lines.push('No failing cases on the last iteration. Do not read this as production-ready; n is small.')
  for (const s of still) lines.push(`- \`${s.caseId}\` (${s.category}): ${s.why}`)
  lines.push('')
  lines.push('## Groundability')
  lines.push(rec.groundability?.summary ?? 'n/a')
  lines.push('')
  lines.push('## Judge')
  lines.push(`Calibration accuracy ${pct(extras?.calAccuracy ?? 0)}. Uncertain cases are listed in report.json.`)
  lines.push('')
  lines.push('## Budget')
  const b = budget.snapshot()
  lines.push(`${b.tokens} tokens, ${b.seconds}s${b.stoppedEarly ? ` — stopped early: ${b.reason}` : ''}`)
  if (rec.requirements?.assumptions.length) {
    lines.push('')
    lines.push('## Assumptions (unattended / defaults)')
    for (const a of rec.requirements.assumptions) lines.push(`- ${a}`)
  }
  if (extras?.tournament) {
    lines.push('')
    lines.push('## Prompt tournament')
    for (const c of extras.tournament.candidates) {
      lines.push(`- ${c.name}: ${pct(c.score)}${c.name === extras.tournament.winner ? ' **winner**' : ''}`)
    }
  }
  if (coverage) {
    lines.push('')
    lines.push('## Requirement coverage')
    for (const t of coverage.topics) {
      lines.push(`- Topic “${t.topic}”: ${t.cases} cases, pass ${(t.passRate * 100).toFixed(0)}%${t.cases === 0 ? ' **coverage gap**' : ''}`)
    }
    for (const t of coverage.refusals) lines.push(`- Refuse “${t.item}”: ${t.cases} cases, pass ${(t.passRate * 100).toFixed(0)}%`)
    for (const d of coverage.docs) lines.push(`- Doc ${d.doc}: ${d.cases} cases, pass ${(d.passRate * 100).toFixed(0)}%`)
  }
  const distrust = rec.results.filter((r) => r.iteration === (rec.iterations.at(-1)?.n ?? 0) && (r.judgeUncertain || r.leaky))
  if (distrust.length) {
    lines.push('')
    lines.push('## Cases I distrust')
    for (const r of distrust) lines.push(`- \`${r.caseId}\`${r.leaky ? ' leaky/closed-book' : ''} ${r.judgeUncertain ? 'judge-uncertain' : ''}`)
  }
  if (nextSteps?.length) {
    lines.push('')
    lines.push('## What I would do next with more budget')
    for (const s of nextSteps) lines.push(`- ${s}`)
  }
  if (rec.runConfig) {
    lines.push('')
    lines.push('## Run config')
    lines.push('```json')
    lines.push(JSON.stringify(rec.runConfig, null, 2))
    lines.push('```')
  }
  if (flags.length) {
    lines.push('')
    lines.push('## Suspicion checks')
    for (const f of flags) lines.push(`- ${f}`)
  }
  lines.push('')
  lines.push('Judge limitation: residual LLM samples are small and can disagree; Wilson intervals on small n are wide.')
  lines.push('This report is a QA note, not a launch certificate.')
  return lines.join('\n')
}

export { scoreResults }
