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

export function writeReport(rec: RunRecord, budget: RunBudget, extras?: { tournament?: Report['tournament']; calAccuracy: number; uncertain: number }) {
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

  const md = renderMarkdown(rec, lastIter?.scoreAfter ?? 0, ci, still, flags, budget, extras)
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
  extras?: { tournament?: Report['tournament']; calAccuracy: number },
) {
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`
  const lines: string[] = []
  lines.push(`# Quality report — ${rec.summary.name}`)
  lines.push('')
  lines.push(`**Final score:** ${pct(score)} (Wilson 95% CI ${pct(ci[0])}–${pct(ci[1])}; n is small).`)
  lines.push(`Models: generator \`${config.genModel}\`, judge \`${config.judgeModel}\`.`)
  lines.push('')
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
  if (flags.length) {
    lines.push('')
    lines.push('## Suspicion checks')
    for (const f of flags) lines.push(`- ${f}`)
  }
  lines.push('')
  lines.push('This report is a QA note, not a launch certificate.')
  return lines.join('\n')
}

export { scoreResults }
