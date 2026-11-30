import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { config } from '../config.js'

const { Pool } = pg
const here = path.dirname(fileURLToPath(import.meta.url))

export let pool: pg.Pool | null = null

function neonUrl(raw: string) {
  const u = new URL(raw)
  u.searchParams.delete('channel_binding')
  if (!u.searchParams.has('sslmode')) u.searchParams.set('sslmode', 'require')
  return u.toString()
}

export async function initDb(): Promise<boolean> {
  if (!config.databaseUrl) {
    if (process.env.VITEST === 'true') return false
    throw new Error('DATABASE_URL is required. Set the Neon pooled connection string in server/.env')
  }
  pool = new Pool({
    connectionString: neonUrl(config.databaseUrl),
    max: 8,
    ssl: { rejectUnauthorized: false },
    statement_timeout: 15_000,
    idleTimeoutMillis: 30_000,
  })
  await pool.query('select 1')
  const sql = fs.readFileSync(path.join(here, '../../prisma/migrations/0001_init/migration.sql'), 'utf8')
  await pool.query(sql)
  await pool.query('ALTER TABLE runs ADD COLUMN IF NOT EXISTS client_id TEXT')
  await pool.query('ALTER TABLE run_events ADD COLUMN IF NOT EXISTS outcome TEXT')
  try {
    await pool.query('CREATE INDEX IF NOT EXISTS chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops)')
  } catch {
    try {
      await pool.query(
        'CREATE INDEX IF NOT EXISTS chunks_embedding_ivf ON chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 10)',
      )
    } catch {
      /* sequential scan is fine for small runs */
    }
  }
  return true
}

export async function pingDb() {
  if (!pool) return false
  try {
    await pool.query('select 1')
    return true
  } catch {
    return false
  }
}
