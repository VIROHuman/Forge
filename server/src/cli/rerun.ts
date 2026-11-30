import { getRun, loadFromPostgres } from '../db/store.js'
import { initDb } from '../db/pg.js'
import { createQueuedRun } from '../orchestrator.js'
import fs from 'node:fs'
import path from 'node:path'
import { runDir } from '../artifacts.js'
import { walkFiles } from '../ingest/parsers.js'

function arg(flag: string) {
  const i = process.argv.indexOf(flag)
  return i === -1 ? undefined : process.argv[i + 1]
}

async function main() {
  const runId = arg('--run')
  if (!runId) {
    console.error('Usage: npm run rerun -- --run <id>')
    process.exit(1)
  }
  await initDb()
  await loadFromPostgres()
  const rec = getRun(runId)
  const docs = path.join(runDir(runId), 'docs')
  const files = walkFiles(docs)
  const neu = createQueuedRun({
    name: `${rec.summary.name} (rerun)`,
    brief: rec.summary.brief,
    files: files.map((f) => ({ originalname: f.rel, buffer: fs.readFileSync(f.abs) })),
    options: rec.options,
    clientId: rec.clientId,
  })
  console.log('rerun', neu, 'from', runId)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
