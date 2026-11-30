import { config, ensureDir } from './config.js'
import { initDb } from './db/pg.js'
import { loadFromPostgres as loadRuns } from './db/store.js'
import { createApp } from './app.js'
import { logInfo, logError } from './log.js'

async function main() {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required')
  }
  const { needsGeminiKey } = await import('./llm/client.js')
  if (needsGeminiKey() && !config.llmApiKey) {
    throw new Error('LLM_API_KEY is required. Add your Gemini API key to server/.env')
  }
  ensureDir(config.artifactsDir)
  const dbOk = await initDb()
  if (!dbOk) throw new Error('Postgres is required. Check DATABASE_URL (Neon).')
  await loadRuns()
  const { startWorker } = await import('./jobs/worker.js')
  startWorker()
  const app = createApp()
  app.listen(config.port, () => {
    logInfo(`ForgeAI API on http://localhost:${config.port}/api`, {
      db: true,
      gen: config.genModelChain,
      embed: config.embedModelChain,
    })
  })
}

main().catch((e) => {
  logError('fatal', e instanceof Error ? e.message : 'failed')
  process.exit(1)
})
