import { Router } from 'express'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import multer from 'multer'
import { z } from 'zod'

const require = createRequire(import.meta.url)
const archiver = require('archiver') as typeof import('archiver')
import { runDir } from '../artifacts.js'
import { loadVisibleRun } from '../access.js'
import { config } from '../config.js'
import {
  getRun,
  listVisibleRuns,
  persistRun,
  setStatus,
  subscribe,
  toDocInfo,
} from '../db/store.js'
import { sendError } from '../http.js'
import { createQueuedRun, killRun, pauseRun, resumeAnswers, resumeApproval, resumeBlocked, resumeRun } from '../orchestrator.js'
import { idempotencyLookup, idempotencyRemember, queueCounts, removeQueued } from '../jobs/queue.js'
import { cancelJobsForRun } from '../jobs/queue.js'
import { buildProgress } from '../progress.js'
import { rejectIfRunLocked } from '../lock.js'
import { buildRequirements } from '../stages/intake.js'
import { RunBudget } from '../llm/budget.js'
import { RequirementsSchema, RunOptionsSchema } from '../types.js'
import { validateUpload } from '../security/upload.js'
import { llmLimiter } from '../middleware/ratelimit.js'

export const runsRouter = Router()
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: config.maxFilesPerRun },
})

const sseOpen = new Map<string, number>()

runsRouter.get('/runs', (req, res) => {
  res.json(listVisibleRuns(req.clientId, req.isAdmin))
})

runsRouter.post('/runs', llmLimiter, upload.array('files[]'), (req, res) => {
  try {
    const idem = req.header('Idempotency-Key')
    if (idem && req.clientId) {
      const existing = idempotencyLookup(req.clientId, idem)
      if (existing) {
        res.setHeader('Location', `/api/runs/${existing}`)
        return res.status(202).json({ runId: existing })
      }
    }
    const counts = queueCounts(req.clientId)
    if (counts.global >= config.maxQueueGlobal || counts.client >= config.maxQueuePerClient) {
      return sendError(res, 429, 'queue_full', 'Job queue is full', { retryAfter: 30 })
    }
    const brief = String(req.body.brief ?? '')
    if (brief.trim().length < 20) return sendError(res, 400, 'bad_brief', 'Brief must be at least 20 characters')
    const files = (req.files as Express.Multer.File[] | undefined) ?? []
    if (!files.length) return sendError(res, 400, 'no_files', 'At least one file is required')
    if (files.length > config.maxFilesPerRun) return sendError(res, 400, 'too_many_files', 'Too many files')
    for (const f of files) validateUpload(f)
    let options = RunOptionsSchema.parse({})
    if (req.body.options) {
      const raw = typeof req.body.options === 'string' ? JSON.parse(req.body.options) : req.body.options
      options = RunOptionsSchema.parse(raw)
    }
    const runId = createQueuedRun({
      brief,
      files: files.map((f) => ({ originalname: f.originalname, buffer: f.buffer })),
      options,
      clientId: req.clientId,
    })
    if (idem && req.clientId) idempotencyRemember(req.clientId, idem, runId)
    res.setHeader('Location', `/api/runs/${runId}`)
    res.status(202).json({ runId })
  } catch (e) {
    const err = e as { code?: string; status?: number; message?: string }
    if (err.code === 'queue_full') return sendError(res, 429, 'queue_full', err.message || 'Queue full', { retryAfter: 30 })
    sendError(res, 400, 'create_failed', e instanceof Error ? e.message : 'create failed')
  }
})

runsRouter.get('/runs/:id', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  res.json({ summary: rec.summary, docs: rec.docs.map(toDocInfo) })
})

runsRouter.get('/runs/:id/events', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  const key = req.clientId || req.ip || 'anon'
  const n = sseOpen.get(key) ?? 0
  if (n >= config.maxSsePerClient) {
    return sendError(res, 429, 'rate_limited', 'Too many live connections')
  }
  sseOpen.set(key, n + 1)
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache, no-store')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.setHeader('Content-Encoding', 'identity')
  const last = Number(req.header('Last-Event-ID') || req.query.lastEventId || 0)
  const writeEv = (e: (typeof rec.events)[number]) => {
    if (e.id) res.write(`id: ${e.id}\n`)
    res.write(`event: ${e.type ?? 'log'}\n`)
    res.write(`data: ${JSON.stringify(e)}\n\n`)
  }
  for (const e of rec.events) {
    if ((e.id ?? 0) > last) writeEv(e)
  }
  const hb = setInterval(() => res.write(`: ping ${Date.now()}\n\n`), 15_000)
  const unsub = subscribe(req.params.id, (e) => {
    if ((e.id ?? 0) > last) writeEv(e)
  })
  req.on('close', () => {
    clearInterval(hb)
    unsub()
    sseOpen.set(key, Math.max(0, (sseOpen.get(key) ?? 1) - 1))
  })
})

runsRouter.get('/runs/:id/progress', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  res.json(rec.progress ?? buildProgress(rec))
})

runsRouter.get('/runs/:id/questions', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  res.json(rec.questions)
})

runsRouter.post('/runs/:id/answers', async (req, res) => {
  const rec = loadVisibleRun(req, res, true)
  if (!rec) return
  try {
    const body = z
      .object({
        answers: z.array(z.object({ questionId: z.string(), answer: z.string().max(2000) })).optional(),
        useDefaults: z.boolean().optional(),
      })
      .strict()
      .parse(req.body ?? {})
    const budget = new RunBudget(rec.options.budgetTokens, rec.options.budgetSeconds)
    if (body.useDefaults) await buildRequirements(rec, { useDefaults: true }, budget)
    else await buildRequirements(rec, body.answers ?? [], budget)
    setStatus(rec.summary.id, 'running', 'requirements')
    resumeAnswers(rec.summary.id)
    persistRun(rec)
    res.json({ ok: true })
  } catch (e) {
    sendError(res, 400, 'answers_failed', e instanceof Error ? e.message : 'failed')
  }
})

runsRouter.get('/runs/:id/requirements', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  if (!rec.requirements) return sendError(res, 404, 'not_ready', 'Requirements not ready')
  res.json(rec.requirements)
})

runsRouter.put('/runs/:id/requirements', (req, res) => {
  const rec = loadVisibleRun(req, res, true)
  if (!rec) return
  if (rejectIfRunLocked(rec, res)) return
  rec.requirements = RequirementsSchema.parse(req.body)
  persistRun(rec)
  res.json(rec.requirements)
})

runsRouter.post('/runs/:id/requirements/approve', (req, res) => {
  const rec = loadVisibleRun(req, res, true)
  if (!rec) return
  setStatus(rec.summary.id, 'running', 'groundability')
  resumeApproval(rec.summary.id)
  res.json({ ok: true })
})

runsRouter.get('/runs/:id/groundability', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  if (!rec.groundability) return sendError(res, 404, 'not_ready', 'Groundability not ready')
  res.json(rec.groundability)
})

runsRouter.post('/runs/:id/resume', (req, res) => {
  const rec = loadVisibleRun(req, res, true)
  if (!rec) return
  if (rec.summary.status === 'paused' || req.body?.action === 'continue') {
    void resumeRun(rec.summary.id, 20)
    return res.json({ ok: true })
  }
  const action = req.body?.action === 'abort' ? 'abort' : 'narrow'
  if (action === 'abort') setStatus(rec.summary.id, 'cancelled', 'groundability')
  else setStatus(rec.summary.id, 'running', 'generation')
  resumeBlocked(rec.summary.id, action)
  res.json({ ok: true })
})

runsRouter.post('/runs/:id/pause', (req, res) => {
  const rec = loadVisibleRun(req, res, true)
  if (!rec) return
  pauseRun(rec.summary.id)
  res.json({ ok: true })
})

runsRouter.post('/runs/:id/kill', (req, res) => {
  const rec = loadVisibleRun(req, res, true)
  if (!rec) return
  killRun(rec.summary.id)
  rec.waiters.answers?.()
  rec.waiters.approval?.()
  rec.waiters.resume?.('abort')
  res.json({ ok: true })
})

runsRouter.post('/runs/:id/cancel', (req, res) => {
  const rec = loadVisibleRun(req, res, true)
  if (!rec) return
  killRun(rec.summary.id)
  rec.waiters.answers?.()
  rec.waiters.approval?.()
  rec.waiters.resume?.('abort')
  res.json({ ok: true })
})

runsRouter.delete('/runs/:id/queue', (req, res) => {
  const rec = loadVisibleRun(req, res, true)
  if (!rec) return
  if (rec.summary.status !== 'queued') return sendError(res, 409, 'not_queued', 'Run is not queued')
  void removeQueued(rec.summary.id)
  setStatus(rec.summary.id, 'cancelled', rec.summary.currentStage)
  res.json({ ok: true })
})

runsRouter.get('/runs/:id/agent', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  const a = rec.agents.at(-1)
  if (!a) return sendError(res, 404, 'not_ready', 'Agent not ready')
  res.json(a)
})

runsRouter.get('/runs/:id/agent/versions', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  res.json(rec.agents)
})

runsRouter.get('/runs/:id/evals', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  let rows = rec.evals
  if (req.query.category) rows = rows.filter((e) => e.category === req.query.category)
  if (req.query.split) rows = rows.filter((e) => e.split === req.query.split)
  res.json(rows)
})

runsRouter.get('/runs/:id/results', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  const iter = req.query.iteration === undefined ? rec.iterations.at(-1)?.n : Number(req.query.iteration)
  res.json(rec.results.filter((r) => r.iteration === iter))
})

runsRouter.get('/runs/:id/iterations', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  res.json(rec.iterations)
})

runsRouter.get('/runs/:id/report', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  if (!rec.report) return sendError(res, 404, 'not_ready', 'Report not ready')
  res.json(rec.report)
})

runsRouter.get('/runs/:id/artifacts.zip', (req, res) => {
  const rec = loadVisibleRun(req, res)
  if (!rec) return
  const dir = runDir(req.params.id)
  res.setHeader('Content-Type', 'application/zip')
  res.setHeader('Content-Disposition', `attachment; filename=${req.params.id}.zip`)
  const archive = archiver('zip')
  archive.on('error', (err: Error) => sendError(res, 500, 'zip', err.message))
  archive.pipe(res)
  archive.directory(dir, false)
  void archive.finalize()
})

runsRouter.post('/runs/:id/regression', llmLimiter, upload.array('files[]'), (req, res) => {
  const rec = loadVisibleRun(req, res, true)
  if (!rec) return
  if (rejectIfRunLocked(rec, res)) return
  try {
    const files = (req.files as Express.Multer.File[] | undefined) ?? []
    for (const f of files) validateUpload(f)
    const runId = createQueuedRun({
      name: `${rec.summary.name} (regression)`,
      brief: rec.summary.brief,
      files: [
        ...rec.docs.map((d) => {
          const p = path.join(runDir(rec.summary.id), 'docs', d.filename)
          return { originalname: d.filename, buffer: fs.existsSync(p) ? fs.readFileSync(p) : Buffer.from(d.text) }
        }),
        ...files.map((f) => ({ originalname: f.originalname, buffer: f.buffer })),
      ],
      options: { ...rec.options, unattended: true },
      clientId: req.clientId,
    })
    const neu = getRun(runId)
    neu.parentRunId = rec.summary.id
    neu.evals = rec.evals
    neu.regressionEvalFrom = rec.summary.id
    res.status(202).json({ runId })
  } catch (e) {
    sendError(res, 400, 'regression_failed', e instanceof Error ? e.message : 'failed')
  }
})
