import { pool } from '../db/pg.js'
import { config } from '../config.js'
import { id } from '../util/text.js'
import type { Stage } from '../types.js'

export type JobKind = 'run' | 'regression' | 'resume' | 'ingest'
export type JobStatus = 'queued' | 'leased' | 'running' | 'paused' | 'done' | 'failed' | 'cancelled'

export interface Job {
  id: string
  runId: string
  kind: JobKind
  status: JobStatus
  stage: Stage | null
  attempt: number
  priority: number
  leaseOwner: string | null
  leaseExpiresAt: number | null
  heartbeatAt: number | null
  payload: Record<string, unknown>
  error: string | null
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
  clientId?: string
}

const memory = new Map<string, Job>()
const idempotency = new Map<string, string>()
export const WORKER_ID = `w-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
const LEASE_MS = 60_000
const MAX_ATTEMPTS = 5

export function resetJobs() {
  memory.clear()
  idempotency.clear()
}

export function idempotencyLookup(clientId: string, key: string) {
  return idempotency.get(`${clientId}::${key}`)
}

export function idempotencyRemember(clientId: string, key: string, runId: string) {
  idempotency.set(`${clientId}::${key}`, runId)
}

export function queueCounts(clientId?: string) {
  const queued = [...memory.values()].filter((j) => j.status === 'queued' || j.status === 'leased' || j.status === 'running')
  return {
    global: queued.length,
    client: clientId ? queued.filter((j) => j.clientId === clientId).length : queued.length,
  }
}

export function queueSnapshot() {
  const queued = [...memory.values()]
    .filter((j) => j.status === 'queued')
    .sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt)
  return queued.map((j, i) => ({ job: j, position: i + 1 }))
}

export function jobForRun(runId: string) {
  return [...memory.values()].find((j) => j.runId === runId && j.status !== 'done' && j.status !== 'failed' && j.status !== 'cancelled')
}

export function runningJob() {
  return [...memory.values()].find((j) => j.status === 'running' || j.status === 'leased')
}

export async function enqueueJob(opts: {
  runId: string
  kind: JobKind
  priority?: number
  clientId?: string
  payload?: Record<string, unknown>
  stage?: Stage
}) {
  const counts = queueCounts(opts.clientId)
  if (counts.global >= config.maxQueueGlobal) {
    const err = Object.assign(new Error('Global job queue is full'), { code: 'queue_full', status: 429 })
    throw err
  }
  if (opts.clientId && counts.client >= config.maxQueuePerClient) {
    const err = Object.assign(new Error('Per-client job queue is full'), { code: 'queue_full', status: 429 })
    throw err
  }
  const job: Job = {
    id: id('job'),
    runId: opts.runId,
    kind: opts.kind,
    status: 'queued',
    stage: opts.stage ?? 'intake',
    attempt: 0,
    priority: opts.priority ?? 0,
    leaseOwner: null,
    leaseExpiresAt: null,
    heartbeatAt: null,
    payload: opts.payload ?? {},
    error: null,
    createdAt: Date.now(),
    startedAt: null,
    finishedAt: null,
    clientId: opts.clientId,
  }
  memory.set(job.id, job)
  if (pool) {
    await pool.query(
      `insert into jobs (id, run_id, kind, status, stage, attempt, priority, payload)
       values ($1,$2,$3,$4,$5,$6,$7,$8)
       on conflict (id) do nothing`,
      [job.id, job.runId, job.kind, job.status, job.stage, job.attempt, job.priority, job.payload],
    )
  }
  return job
}

export function queuePosition(runId: string): number | null {
  const snap = queueSnapshot()
  const hit = snap.find((s) => s.job.runId === runId)
  return hit?.position ?? null
}

export async function claimNext(): Promise<Job | null> {
  const now = Date.now()
  for (const j of memory.values()) {
    if ((j.status === 'leased' || j.status === 'running') && j.leaseExpiresAt && j.leaseExpiresAt < now) {
      j.attempt += 1
      if (j.attempt >= MAX_ATTEMPTS) {
        j.status = 'failed'
        j.error = 'Lease expired too many times; marked failed.'
        j.finishedAt = now
      } else {
        j.status = 'queued'
        j.leaseOwner = null
        j.leaseExpiresAt = null
      }
    }
  }
  if (pool) {
    const client = await pool.connect()
    try {
      await client.query('begin')
      const { rows } = await client.query(
        `select id from jobs
         where status = 'queued'
            or (status in ('leased','running') and lease_expires_at is not null and lease_expires_at < now())
         order by priority desc, created_at asc
         for update skip locked
         limit 1`,
      )
      if (!rows[0]) {
        await client.query('rollback')
      } else {
        const { rows: updated } = await client.query(
          `update jobs set status='leased', lease_owner=$1, lease_expires_at=now() + interval '60 seconds', heartbeat_at=now(),
            attempt = attempt + case when status in ('leased','running') then 1 else 0 end
           where id=$2 returning *`,
          [WORKER_ID, rows[0].id],
        )
        await client.query('commit')
        const row = updated[0]
        const job = upsertFromRow(row)
        return job
      }
    } catch {
      try {
        await pool.query('rollback')
      } catch {
        /* ignore */
      }
    } finally {
      client.release()
    }
  }
  const next = [...memory.values()]
    .filter((j) => j.status === 'queued')
    .sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt)[0]
  if (!next) return null
  next.status = 'leased'
  next.leaseOwner = WORKER_ID
  next.leaseExpiresAt = now + LEASE_MS
  next.heartbeatAt = now
  next.startedAt = next.startedAt ?? now
  return next
}

function upsertFromRow(row: Record<string, unknown>): Job {
  const existing = memory.get(String(row.id))
  const job: Job = existing ?? {
    id: String(row.id),
    runId: String(row.run_id),
    kind: row.kind as JobKind,
    status: row.status as JobStatus,
    stage: (row.stage as Stage) ?? null,
    attempt: Number(row.attempt ?? 0),
    priority: Number(row.priority ?? 0),
    leaseOwner: (row.lease_owner as string) ?? null,
    leaseExpiresAt: row.lease_expires_at ? new Date(String(row.lease_expires_at)).getTime() : null,
    heartbeatAt: row.heartbeat_at ? new Date(String(row.heartbeat_at)).getTime() : null,
    payload: (row.payload as Record<string, unknown>) ?? {},
    error: (row.error as string) ?? null,
    createdAt: row.created_at ? new Date(String(row.created_at)).getTime() : Date.now(),
    startedAt: row.started_at ? new Date(String(row.started_at)).getTime() : null,
    finishedAt: row.finished_at ? new Date(String(row.finished_at)).getTime() : null,
  }
  memory.set(job.id, job)
  return job
}

export async function heartbeat(job: Job) {
  job.heartbeatAt = Date.now()
  job.leaseExpiresAt = Date.now() + LEASE_MS
  if (pool) {
    await pool.query(`update jobs set heartbeat_at=now(), lease_expires_at=now() + interval '60 seconds' where id=$1`, [job.id])
  }
}

export async function setJobStatus(job: Job, status: JobStatus, extra?: { error?: string; stage?: Stage }) {
  job.status = status
  if (extra?.error) job.error = extra.error
  if (extra?.stage) job.stage = extra.stage
  if (status === 'running') job.startedAt = job.startedAt ?? Date.now()
  if (status === 'done' || status === 'failed' || status === 'cancelled' || status === 'paused') {
    if (status !== 'paused') job.finishedAt = Date.now()
    job.leaseOwner = null
    job.leaseExpiresAt = null
  }
  if (pool) {
    await pool.query(
      `update jobs set status=$2, error=$3, stage=$4, finished_at=case when $2 in ('done','failed','cancelled') then now() else finished_at end,
        lease_owner=case when $2 in ('paused','done','failed','cancelled') then null else lease_owner end
       where id=$1`,
      [job.id, status, job.error, job.stage],
    )
  }
}

export async function cancelJobsForRun(runId: string) {
  for (const j of memory.values()) {
    if (j.runId === runId && (j.status === 'queued' || j.status === 'leased' || j.status === 'running' || j.status === 'paused')) {
      await setJobStatus(j, 'cancelled')
    }
  }
}

export async function removeQueued(runId: string) {
  const j = [...memory.values()].find((x) => x.runId === runId && x.status === 'queued')
  if (!j) return false
  await setJobStatus(j, 'cancelled')
  return true
}

export function hasWork() {
  return [...memory.values()].some((j) => j.status === 'queued' || j.status === 'leased' || j.status === 'running')
}
