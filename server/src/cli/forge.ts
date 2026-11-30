import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { config } from '../config.js'
import { initDb } from '../db/pg.js'
import { loadFromPostgres } from '../db/store.js'
import { createQueuedRun } from '../orchestrator.js'
import { RunOptionsSchema } from '../types.js'
import { walkFiles } from '../ingest/parsers.js'

function arg(flag: string) {
  const i = process.argv.indexOf(flag)
  if (i === -1) return undefined
  return process.argv[i + 1]
}
function has(flag: string) {
  return process.argv.includes(flag)
}

async function main() {
  await initDb()
  await loadFromPostgres()

  let brief = arg('--brief') ?? ''
  const briefFile = arg('--brief-file')
  if (briefFile) brief = fs.readFileSync(briefFile, 'utf8')
  let docs = arg('--docs')
  const demo = arg('--demo')
  let name = arg('--name')
  if (demo) {
    const root = path.join(config.demosDir, demo)
    brief = fs.readFileSync(path.join(root, 'brief.txt'), 'utf8')
    docs = path.join(root, 'docs')
    name = demo
  }
  if (!brief || !docs) {
    console.error('Usage: npm run forge -- --brief "..." --docs ./folder --unattended [--budget-tokens N]')
    process.exit(1)
  }
  const files = walkFiles(docs)
  const profile = (arg('--profile') as 'quick' | 'review' | 'full' | undefined) ?? 'review'
  const options = RunOptionsSchema.parse({
    unattended: has('--unattended') || Boolean(demo) || !has('--interactive'),
    humanCheckpoint: has('--checkpoint'),
    tournament: profile === 'full' && !has('--no-tournament'),
    budgetTokens: Number(arg('--budget-tokens') ?? (profile === 'quick' ? 40000 : 120000)),
    budgetSeconds: Number(arg('--budget-seconds') ?? (profile === 'review' ? 1200 : 900)),
    profile,
  })
  console.log(`profile=${profile} estimate ${profile === 'review' ? '~15–20 min' : profile === 'quick' ? '~5 min' : 'full budget'}`)
  const runId = createQueuedRun({
    name,
    brief,
    files: files.map((f) => ({ originalname: f.rel, buffer: fs.readFileSync(f.abs) })),
    options,
    isDemo: Boolean(demo),
  })
  console.log('runId', runId)
  const { getRun } = await import('../db/store.js')
  if (has('--interactive')) {
    const rec0 = getRun(runId)
    while (rec0.summary.status === 'queued' || rec0.summary.status === 'running') {
      await new Promise((r) => setTimeout(r, 400))
      if (getRun(runId).summary.status === 'awaiting_answers') break
    }
    const recQ = getRun(runId)
    if (recQ.summary.status === 'awaiting_answers') {
      const rl = readline.createInterface({ input: stdin, output: stdout })
      const answers: { questionId: string; answer: string }[] = []
      for (const q of recQ.questions.slice(0, 5)) {
        const a = await rl.question(`${q.text}\n[${q.suggestedAnswers?.[0] ?? 'Enter for default'}] `)
        answers.push({ questionId: q.id, answer: a.trim() || q.suggestedAnswers?.[0] || '' })
      }
      rl.close()
      const { buildRequirements } = await import('../stages/intake.js')
      const { RunBudget } = await import('../llm/budget.js')
      await buildRequirements(recQ, answers, recQ.budget ?? new RunBudget(options.budgetTokens, options.budgetSeconds))
      const { resumeAnswers } = await import('../orchestrator.js')
      resumeAnswers(runId)
    }
  }
  for (;;) {
    await new Promise((r) => setTimeout(r, 500))
    const rec = getRun(runId)
    const p = rec.progress
    process.stdout.write(
      `\r${rec.summary.status} / ${rec.summary.currentStage} ${p ? `${p.overallPct}% ${p.currentActivity}` : ''}   `,
    )
    const st = rec.summary.status
    if (['completed', 'failed', 'cancelled'].includes(st)) break
    if (st === 'blocked' && options.unattended) continue
    if (st === 'blocked' || st === 'awaiting_answers' || st === 'awaiting_approval') {
      if (!has('--interactive') && !options.unattended) break
      if (st !== 'blocked' || !options.unattended) {
        if (!options.unattended && !has('--interactive')) break
      }
    }
  }
  const rec = getRun(runId)
  console.log('\nstatus', rec.summary.status, 'score', rec.summary.finalScore)
  console.log('report', path.join(config.artifactsDir, runId, 'report.md'))
  if (rec.report) {
    console.log('scorecard', rec.iterations.map((i) => `${i.n}:${(i.scoreAfter * 100).toFixed(1)}%`).join(' '))
  }
  if (demo && rec.report) {
    const dest = path.join(config.demosDir, demo, 'artifacts')
    fs.cpSync(path.join(config.artifactsDir, runId), dest, { recursive: true })
    console.log('copied artifacts to', dest)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
