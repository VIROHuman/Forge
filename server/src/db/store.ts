import type {
  AgentDefinition,
  CaseResult,
  Chunk,
  DocInfo,
  DocProfile,
  EvalCase,
  GroundabilityReport,
  Iteration,
  Question,
  Report,
  Requirements,
  RunCheckpoint,
  RunEvent,
  RunOptions,
  RunProgress,
  RunStatus,
  RunSummary,
  Stage,
} from '../types.js'
import type { RunBudget } from '../llm/budget.js'
import { resetJobs } from '../jobs/queue.js'
import { resetScheduler } from '../llm/scheduler.js'
import { pool } from './pg.js'

export interface RunRecord {
  clientId?: string
  summary: RunSummary
  options: RunOptions
  docs: DocProfile[]
  chunks: Chunk[]
  questions: Question[]
  answers?: Record<string, string>
  requirements?: Requirements
  groundability?: GroundabilityReport
  agents: AgentDefinition[]
  evals: EvalCase[]
  results: CaseResult[]
  iterations: Iteration[]
  report?: Report
  events: RunEvent[]
  waiters: {
    answers?: () => void
    approval?: () => void
    resume?: (action: 'narrow' | 'abort') => void
  }
  parentRunId?: string
  regressionEvalFrom?: string
  checkpoint?: RunCheckpoint
  progress?: RunProgress
  ingestionWarnings?: string[]
  runConfig?: Record<string, unknown>
  embedFallback?: 'bm25'
  judgeFallback?: boolean
  abort?: AbortController
  budget?: RunBudget
  humanWaitMs?: number
  docsFolder?: string
  userPaused?: boolean
  killRequested?: boolean
  elapsedFrozen?: number
}

const runs = new Map<string, RunRecord>()
const sessions = new Map<string, { agentId: string; messages: unknown[] }>()

export function getRun(id: string) {
  const r = runs.get(id)
  if (!r) throw new Error(`Run ${id} not found`)
  return r
}

export function maybeRun(id: string) {
  return runs.get(id)
}

export function listRuns(): RunSummary[] {
  return [...runs.values()].map((r) => r.summary).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
}

export function resetStore() {
  runs.clear()
  sessions.clear()
  resetJobs()
  resetScheduler()
}

export function canReadRun(rec: RunRecord, clientId: string, admin: boolean) {
  if (admin) return true
  if (rec.summary.isDemo) return true
  return Boolean(clientId) && rec.clientId === clientId
}

export function listVisibleRuns(clientId: string, admin: boolean): RunSummary[] {
  return [...runs.values()]
    .filter((r) => canReadRun(r, clientId, admin))
    .map((r) => r.summary)
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
}

export function visibleRecords(clientId: string, admin: boolean) {
  return [...runs.values()].filter((r) => canReadRun(r, clientId, admin))
}

export function activeRunCount(clientId?: string) {
  return [...runs.values()].filter((r) => {
    const live = r.summary.status === 'queued' || r.summary.status === 'running'
    if (!live) return false
    if (clientId) return r.clientId === clientId
    return true
  }).length
}

export function putRun(rec: RunRecord) {
  runs.set(rec.summary.id, rec)
  void persistRun(rec)
}

export function addEvent(runId: string, event: RunEvent) {
  const rec = getRun(runId)
  const nextId = (rec.events.at(-1)?.id ?? 0) + 1
  const full: RunEvent = { ...event, id: event.id ?? nextId, type: event.type ?? 'log' }
  rec.events.push(full)
  emitLocal(runId, full)
  if (pool) {
    void pool.query(
      'insert into run_events (run_id, ts, stage, level, outcome, message, data) values ($1,$2,$3,$4,$5,$6,$7)',
      [
        runId,
        full.ts,
        full.stage,
        full.level,
        full.outcome ?? (full.level === 'error' || full.level === 'warn' ? 'fail' : 'pass'),
        full.message,
        { ...(typeof full.data === 'object' && full.data ? full.data : { data: full.data }), eventType: full.type, eventId: full.id },
      ],
    )
  }
  return full
}

export function setStatus(runId: string, status: RunStatus, stage: Stage) {
  const rec = getRun(runId)
  rec.summary.status = status
  rec.summary.currentStage = stage
  void persistRun(rec)
}

export function listAgents() {
  const out: { id: string; name: string; runId: string; version: number }[] = []
  for (const rec of runs.values()) {
    const a = rec.agents.at(-1)
    if (a && rec.summary.status === 'completed') {
      out.push({ id: a.id, name: a.name, runId: rec.summary.id, version: a.version })
    }
  }
  return out
}

export function findAgent(agentId: string): { agent: AgentDefinition; run: RunRecord } | undefined {
  for (const rec of runs.values()) {
    const a = rec.agents.find((x) => x.id === agentId) ?? rec.agents.find((x) => x.id === agentId && x.version)
    const last = rec.agents.filter((x) => x.id === agentId).at(-1)
    if (last) return { agent: last, run: rec }
    if (a) return { agent: a, run: rec }
  }
  return undefined
}

export function getSession(id: string) {
  return sessions.get(id)
}
export function putSession(id: string, agentId: string) {
  const s = sessions.get(id) ?? { agentId, messages: [] }
  sessions.set(id, s)
  return s
}

type Listener = (e: RunEvent) => void
const listeners = new Map<string, Set<Listener>>()

export function subscribe(runId: string, fn: Listener) {
  const set = listeners.get(runId) ?? new Set()
  set.add(fn)
  listeners.set(runId, set)
  return () => set.delete(fn)
}

function emitLocal(runId: string, e: RunEvent) {
  listeners.get(runId)?.forEach((fn) => fn(e))
}

export async function persistRun(rec: RunRecord) {
  if (!pool) return
  const { summary } = rec
  const payload = {
    clientId: rec.clientId,
    options: rec.options,
    questions: rec.questions,
    answers: rec.answers,
    requirements: rec.requirements,
    groundability: rec.groundability,
    agents: rec.agents,
    evals: rec.evals,
    results: rec.results,
    iterations: rec.iterations,
    report: rec.report,
    parentRunId: rec.parentRunId,
    checkpoint: rec.checkpoint,
    progress: rec.progress,
    ingestionWarnings: rec.ingestionWarnings,
    runConfig: rec.runConfig,
    embedFallback: rec.embedFallback,
    judgeFallback: rec.judgeFallback,
    elapsedFrozen: rec.elapsedFrozen,
    userPaused: rec.userPaused,
    killRequested: rec.killRequested,
  }
  await pool.query(
    `insert into runs (id, name, brief, status, current_stage, created_at, is_demo, client_id, payload)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict (id) do update set
       name=excluded.name, brief=excluded.brief, status=excluded.status,
       current_stage=excluded.current_stage, client_id=excluded.client_id, payload=excluded.payload`,
    [
      summary.id,
      summary.name,
      summary.brief,
      summary.status,
      summary.currentStage,
      summary.createdAt,
      summary.isDemo,
      rec.clientId ?? null,
      payload,
    ],
  )
  for (const d of rec.docs) {
    await pool.query(
      `insert into documents (id, run_id, filename, type, profile) values ($1,$2,$3,$4,$5)
       on conflict (id) do update set profile=excluded.profile`,
      [d.id, summary.id, d.filename, d.type, d],
    )
  }
}

export async function persistChunks(runId: string, chunks: Chunk[]) {
  if (!pool) return
  for (const c of chunks) {
    const vec = c.embedding.length ? `[${c.embedding.join(',')}]` : null
    await pool.query(
      `insert into chunks (id, run_id, doc_id, filename, chunk_index, text, embedding)
       values ($1,$2,$3,$4,$5,$6,$7::vector)
       on conflict (id) do update set text=excluded.text, embedding=excluded.embedding`,
      [c.id, runId, c.docId, c.filename, c.index, c.text, vec],
    )
  }
}

export async function loadFromPostgres() {
  if (!pool) return 0
  const { rows } = await pool.query('select * from runs')
  for (const row of rows) {
    const payload = row.payload ?? {}
    const docsRes = await pool.query('select profile from documents where run_id=$1', [row.id])
    const chRes = await pool.query(
      'select id, run_id, doc_id, filename, chunk_index, text, embedding::text from chunks where run_id=$1',
      [row.id],
    )
    const evRes = await pool.query(
      'select id, ts, stage, level, outcome, message, data from run_events where run_id=$1 order by id',
      [row.id],
    )
    const rec: RunRecord = {
      summary: {
        id: row.id,
        name: row.name,
        brief: row.brief,
        status: row.status,
        currentStage: row.current_stage,
        createdAt: new Date(row.created_at).toISOString(),
        isDemo: row.is_demo,
        baselineScore: payload.iterations?.[0]?.scoreAfter,
        finalScore: payload.report?.finalScore,
        agentId: payload.agents?.at(-1)?.id,
      },
      options: payload.options ?? {
        unattended: false,
        humanCheckpoint: false,
        tournament: true,
        budgetTokens: 120000,
        budgetSeconds: 900,
      },
      docs: docsRes.rows.map((r: { profile: DocProfile }) => r.profile),
      chunks: chRes.rows.map((r: { id: string; run_id: string; doc_id: string; filename: string; chunk_index: number; text: string; embedding: string }) => ({
        id: r.id,
        runId: r.run_id,
        docId: r.doc_id,
        filename: r.filename,
        index: r.chunk_index,
        text: r.text,
        embedding: parseVector(r.embedding),
      })),
      questions: payload.questions ?? [],
      answers: payload.answers,
      requirements: payload.requirements,
      groundability: payload.groundability,
      agents: payload.agents ?? [],
      evals: payload.evals ?? [],
      results: payload.results ?? [],
      iterations: payload.iterations ?? [],
      report: payload.report,
      events: evRes.rows.map(
        (e: {
          id?: number
          ts: Date
          stage: Stage
          level: RunEvent['level']
          outcome?: RunEvent['outcome']
          message: string
          data: { eventType?: RunEvent['type']; eventId?: number } & Record<string, unknown>
        }) => ({
          id: e.id ?? e.data?.eventId,
          type: e.data?.eventType ?? 'log',
          ts: new Date(e.ts).toISOString(),
          stage: e.stage,
          level: e.level,
          outcome: e.outcome === 'fail' || e.level === 'error' || e.level === 'warn' ? 'fail' : 'pass',
          message: e.message,
          data: e.data,
        }),
      ),
      waiters: {},
      clientId: row.client_id ?? payload.clientId,
      parentRunId: payload.parentRunId,
      checkpoint: payload.checkpoint,
      progress: payload.progress,
      ingestionWarnings: payload.ingestionWarnings,
      runConfig: payload.runConfig,
      embedFallback: payload.embedFallback,
      judgeFallback: payload.judgeFallback,
      elapsedFrozen: payload.elapsedFrozen,
      userPaused: payload.userPaused,
      killRequested: payload.killRequested,
      abort: new AbortController(),
    }
    runs.set(rec.summary.id, rec)
  }
  return rows.length
}

function parseVector(s: string | null): number[] {
  if (!s) return []
  return s
    .replace(/[\[\]]/g, '')
    .split(',')
    .map((x) => Number(x))
    .filter((n) => !Number.isNaN(n))
}

export function toDocInfo(d: DocProfile): DocInfo {
  return {
    id: d.id,
    filename: d.filename,
    type: d.type,
    pages: d.pages,
    chunks: d.chunks,
    summary: d.summary,
    topics: d.topics,
    warnings: d.warnings,
    unreadable: d.unreadable,
    language: d.language,
  }
}

export function allRuns() {
  return runs
}
