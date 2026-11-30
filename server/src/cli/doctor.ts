import { config } from '../config.js'
import { initDb, pingDb } from '../db/pg.js'
import { createLiveClient, pingLlm } from '../llm/client.js'

async function main() {
  const fails: string[] = []
  const ok = (name: string, pass: boolean, fix: string) => {
    console.log(pass ? `ok  ${name}` : `FAIL ${name}`)
    if (!pass) fails.push(fix)
  }
  if (!config.databaseUrl) fails.push('Set DATABASE_URL in server/.env')
  else {
    try {
      await initDb()
      ok('database', await pingDb(), 'Check DATABASE_URL (Neon pooled) and run CREATE EXTENSION vector; then npx prisma db push')
    } catch (e) {
      ok('database', false, e instanceof Error ? e.message : 'initDb failed')
    }
  }
  const llm = await pingLlm()
  ok('llm reachable', llm, 'Set LLM_API_KEY and/or DEEPSEEK_API_KEY')
  const client = createLiveClient()
  try {
    const r = await client.chat([{ role: 'user', content: 'ping' }])
    ok('gen model', Boolean(r.text), `Chain ${config.genModelChain}`)
  } catch (e) {
    ok('gen model', false, `GEN_MODEL ${config.genModelChain}: ${e instanceof Error ? e.message : e}`)
  }
  try {
    const r = await client.chat([{ role: 'user', content: 'ping' }], { model: config.judgeModel, role: 'judge' })
    ok('judge model', Boolean(r.text), `JUDGE_MODEL ${config.judgeModelChain}`)
  } catch (e) {
    ok('judge model', false, `JUDGE_MODEL: ${e instanceof Error ? e.message : e}`)
  }
  try {
    const v = await client.embed(['dimension check'])
    ok('embed model', v[0]?.length === 768, `EMBED_MODEL ${config.embedModelChain} must return 768 dims (got ${v[0]?.length ?? 0})`)
  } catch (e) {
    ok('embed model', false, `EMBED_MODEL: ${e instanceof Error ? e.message : e}`)
  }
  try {
    const fs = await import('node:fs')
    fs.mkdirSync(config.artifactsDir, { recursive: true })
    ok('artifacts dir writable', true, '')
  } catch {
    ok('artifacts dir writable', false, `Cannot write ${config.artifactsDir}`)
  }
  if (fails.filter(Boolean).length) {
    console.log('\nFix:')
    for (const f of fails.filter(Boolean)) console.log(' -', f)
    process.exit(1)
  }
  console.log('\nAll doctor checks passed.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
