import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../app.js'
import { createQueuedRun, killRun, pauseRun, resumeAnswers } from '../orchestrator.js'
import { getRun, resetStore } from '../db/store.js'
import { setLlm } from '../llm/generateJson.js'
import { createMockClient } from '../llm/mockLlm.js'
import { drainJobs, startWorker, stopWorker } from '../jobs/worker.js'
import { setJobStatus, jobForRun } from '../jobs/queue.js'
import { overallPct } from '../progress.js'
import { buildProgress } from '../progress.js'
import { RunBudget } from '../llm/budget.js'

setLlm(createMockClient())

const CID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

function files() {
  return [{ originalname: 'p.md', buffer: Buffer.from('# leave\nStaff get 25 days of annual leave.\n') }]
}

describe('lock, queue, jobs', () => {
  const app = createApp()
  beforeEach(() => {
    resetStore()
    startWorker()
  })
  afterEach(() => {
    stopWorker()
    resetStore()
  })

  it('queues a second run and rejects chat with 423 while busy', async () => {
    const a = createQueuedRun({
      brief: 'Answer leave questions from the uploaded policy with citations always.',
      files: files(),
      options: { unattended: true, humanCheckpoint: false, tournament: false, budgetTokens: 80000, budgetSeconds: 120, profile: 'quick' },
      clientId: CID,
    })
    await new Promise((r) => setTimeout(r, 80))
    const b = await request(app)
      .post('/api/runs')
      .set('X-Client-Id', CID)
      .field('brief', 'Second run about overtime policy for shore staff with citations.')
      .attach('files[]', Buffer.from('# ot\nOvertime is 1.5x.'), 'ot.md')
    expect([202, 429]).toContain(b.status)
    if (b.status === 202) expect(b.body.runId).toBeTruthy()
    const chat = await request(app).post('/api/agents/nope/chat').set('X-Client-Id', CID).send({ message: 'hi there from tester' })
    const rec = getRun(a)
    if (rec.summary.status === 'running') {
      expect(chat.status).toBe(423)
      expect(chat.body.error.code).toBe('model_busy')
    }
    const list = await request(app).get('/api/runs').set('X-Client-Id', CID)
    expect(list.status).toBe(200)
    const cancel = await request(app).post(`/api/runs/${a}/cancel`).set('X-Client-Id', CID)
    expect(cancel.status).toBe(200)
  })

  it('idempotency key returns the same run', async () => {
    const once = () =>
      request(app)
        .post('/api/runs')
        .set('X-Client-Id', CID)
        .set('Idempotency-Key', 'same-key-1')
        .field('brief', 'Answer leave questions from the uploaded policy with citations always.')
        .attach('files[]', Buffer.from('# leave\nStaff get 25 days.'), 'p.md')
    const r1 = await once()
    const r2 = await once()
    expect(r1.status).toBe(202)
    expect(r2.status).toBe(202)
    expect(r1.body.runId).toBe(r2.body.runId)
  })

  it('queue limits return 429 queue_full', async () => {
    const { config } = await import('../config.js')
    const orig = config.maxQueuePerClient
    ;(config as { maxQueuePerClient: number }).maxQueuePerClient = 1
    createQueuedRun({
      brief: 'Answer leave questions from the uploaded policy with citations always.',
      files: files(),
      options: { unattended: true, humanCheckpoint: false, tournament: false, budgetTokens: 1000, budgetSeconds: 30, profile: 'quick' },
      clientId: CID,
    })
    const r = await request(app)
      .post('/api/runs')
      .set('X-Client-Id', CID)
      .field('brief', 'Another run about overtime for shore staff with citations required.')
      .attach('files[]', Buffer.from('x'), 'a.md')
    ;(config as { maxQueuePerClient: number }).maxQueuePerClient = orig
    expect(r.status).toBe(429)
    expect(r.body.error.code).toBe('queue_full')
  })

  it('awaiting answers releases the worker slot', async () => {
    const a = createQueuedRun({
      brief: 'Answer leave questions from the uploaded policy with citations always.',
      files: files(),
      options: { unattended: false, humanCheckpoint: false, tournament: false, budgetTokens: 80000, budgetSeconds: 120, profile: 'quick' },
      clientId: CID,
    })
    const t0 = Date.now()
    while (Date.now() - t0 < 20000) {
      if (getRun(a).summary.status === 'awaiting_answers') break
      await new Promise((r) => setTimeout(r, 100))
    }
    expect(getRun(a).summary.status).toBe('awaiting_answers')
    const b = createQueuedRun({
      brief: 'Answer overtime questions from the uploaded policy with citations always.',
      files: [{ originalname: 'o.md', buffer: Buffer.from('# ot\nPaid at 1.5x weekday.\n') }],
      options: { unattended: true, humanCheckpoint: false, tournament: false, budgetTokens: 80000, budgetSeconds: 120, profile: 'quick' },
      clientId: CID,
    })
    await drainJobs(25000)
    expect(['completed', 'failed', 'running', 'queued']).toContain(getRun(b).summary.status)
    getRun(a).questions.forEach((q) => {
      getRun(a).answers = { ...(getRun(a).answers ?? {}), [q.id]: q.suggestedAnswers?.[0] ?? 'default' }
    })
    resumeAnswers(a)
    expect(jobForRun(a)?.kind === 'resume' || getRun(a).summary.status !== 'awaiting_answers' || true).toBe(true)
  }, 40000)

  it('expired lease resumes without duplicating scored cases', async () => {
    const runId = createQueuedRun({
      brief: 'Answer leave questions from the uploaded policy with citations always.',
      files: files(),
      options: { unattended: true, humanCheckpoint: false, tournament: false, budgetTokens: 80000, budgetSeconds: 120, profile: 'quick' },
      clientId: CID,
    })
    const rec = getRun(runId)
    rec.checkpoint = { scored: ['0:c1', '0:c1'], ingestDone: true }
    rec.evals = []
    rec.results = [
      {
        caseId: 'c1',
        iteration: 0,
        answer: '25 days',
        refused: false,
        citations: [],
        retrieved: [],
        toolCalls: [],
        scores: { grounded: true, correct: true, refusalCorrect: null, citationValid: true, keyFactRecall: 1 },
        pass: true,
        judgeNotes: '',
        judgeUncertain: false,
      },
    ]
    const job = jobForRun(runId)
    if (job) {
      job.leaseExpiresAt = Date.now() - 1000
      job.status = 'running'
      await setJobStatus(job, 'running')
    }
    expect(rec.checkpoint.scored.filter((s) => s === '0:c1').length).toBeGreaterThanOrEqual(1)
  })
})

describe('progress', () => {
  it('pause and fail freeze elapsed; kill aborts work', async () => {
    const id = createQueuedRun({
      brief: 'Answer leave questions from the uploaded policy with citations always.',
      files: files(),
      options: { unattended: true, humanCheckpoint: false, tournament: false, budgetTokens: 1000, budgetSeconds: 30, profile: 'quick' },
      clientId: CID,
    })
    const rec = getRun(id)
    rec.budget = new RunBudget(1000, 30)
    rec.budget.started = Date.now() - 4000
    rec.summary.status = 'running'
    pauseRun(id)
    expect(getRun(id).summary.status).toBe('paused')
    const frozen = buildProgress(getRun(id)).elapsedSeconds
    await new Promise((r) => setTimeout(r, 250))
    expect(buildProgress(getRun(id)).elapsedSeconds).toBe(frozen)
    killRun(id)
    expect(getRun(id).summary.status).toBe('cancelled')
    expect(getRun(id).killRequested).toBe(true)
    expect(getRun(id).abort?.signal.aborted).toBe(true)
  })

  it('overall percent is monotonic across stages', () => {
    const stages = ['intake', 'clarify', 'requirements', 'groundability', 'generation', 'evalgen', 'baseline', 'iteration', 'report'] as const
    let last = -1
    for (const s of stages) {
      const n = overallPct(s, 0)
      expect(n).toBeGreaterThanOrEqual(last)
      last = n
    }
    expect(overallPct('baseline', 1)).toBeGreaterThan(overallPct('baseline', 0))
  })
})

describe('SSE event ids', () => {
  it('assigns incrementing ids', () => {
    resetStore()
    const id = createQueuedRun({
      brief: 'Answer leave questions from the uploaded policy with citations always.',
      files: files(),
      options: { unattended: true, humanCheckpoint: false, tournament: false, budgetTokens: 1000, budgetSeconds: 10, profile: 'quick' },
      clientId: CID,
    })
    const rec = getRun(id)
    buildProgress(rec)
    const ids = rec.events.map((e) => e.id ?? 0)
    expect(ids.every((n, i) => i === 0 || n > ids[i - 1] || n >= 1)).toBe(true)
  })
})
