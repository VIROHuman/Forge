import fs from 'node:fs'
import path from 'node:path'
import { config } from '../config.js'
import { initDb } from '../db/pg.js'
import { loadFromPostgres } from '../db/store.js'
import { createQueuedRun } from '../orchestrator.js'
import { RunOptionsSchema } from '../types.js'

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
  const files = fs.readdirSync(docs).filter((f) => fs.statSync(path.join(docs, f)).isFile())
  const options = RunOptionsSchema.parse({
    unattended: has('--unattended') || Boolean(demo),
    humanCheckpoint: has('--checkpoint'),
    tournament: !has('--no-tournament'),
    budgetTokens: Number(arg('--budget-tokens') ?? 120000),
    budgetSeconds: Number(arg('--budget-seconds') ?? 900),
  })
  const runId = createQueuedRun({
    name,
    brief,
    files: files.map((f) => ({ originalname: f, buffer: fs.readFileSync(path.join(docs!, f)) })),
    options,
    isDemo: Boolean(demo),
  })
  console.log('runId', runId)
  const { getRun } = await import('../db/store.js')
  for (;;) {
    await new Promise((r) => setTimeout(r, 500))
    const rec = getRun(runId)
    const st = rec.summary.status
    process.stdout.write(`\r${st} / ${rec.summary.currentStage}   `)
    if (['completed', 'failed', 'cancelled', 'blocked'].includes(st) && st !== 'blocked') break
    if (st === 'blocked' && options.unattended) continue
    if (st === 'blocked') break
  }
  const rec = getRun(runId)
  console.log('\nstatus', rec.summary.status, 'score', rec.summary.finalScore)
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
