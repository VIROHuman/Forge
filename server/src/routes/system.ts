import { Router } from 'express'
import { config } from '../config.js'
import { pingDb } from '../db/pg.js'
import { pingLlm } from '../llm/client.js'
import { maybeRun } from '../db/store.js'
import { queueSnapshot, runningJob } from '../jobs/queue.js'
import { buildProgress } from '../progress.js'
import type { SystemStatus } from '../types.js'

export const systemRouter = Router()

systemRouter.get('/system/status', async (_req, res) => {
  const job = runningJob()
  const rec = job ? maybeRun(job.runId) : undefined
  const p = rec ? rec.progress ?? buildProgress(rec) : undefined
  const db = await pingDb()
  const llm = await pingLlm()
  const body: SystemStatus = {
    lockMode: config.lockMode,
    llm: {
      busy: Boolean(rec && rec.summary.status === 'running'),
      activeRunId: rec?.summary.id ?? null,
      activeRunName: rec?.summary.name ?? null,
      stage: p?.stage,
      pct: p?.overallPct,
    },
    queue: queueSnapshot().map((s) => ({
      runId: s.job.runId,
      name: maybeRun(s.job.runId)?.summary.name ?? s.job.runId,
      position: s.position,
    })),
    limits: {
      maxQueuePerClient: config.maxQueuePerClient,
      maxQueueGlobal: config.maxQueueGlobal,
      evalConcurrency: config.evalConcurrency,
    },
    health: { db, llm, models: { gen: llm, judge: llm, embed: llm } },
  }
  res.json(body)
})
