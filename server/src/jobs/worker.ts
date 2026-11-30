import { getRun, maybeRun } from '../db/store.js'
import { executeRun } from '../orchestrator.js'
import { runDir } from '../artifacts.js'
import path from 'node:path'
import { claimNext, heartbeat, hasWork, setJobStatus, type Job } from './queue.js'
import { runWithLlmContext } from '../llm/scheduler.js'

let timer: NodeJS.Timeout | null = null
let beating: NodeJS.Timeout | null = null
let current: Job | null = null
let looping = false

export function startWorker() {
  if (timer) return
  timer = setInterval(() => void tick(), 1000)
  beating = setInterval(() => {
    if (current) void heartbeat(current)
  }, 15_000)
  void tick()
}

export function stopWorker() {
  if (timer) clearInterval(timer)
  timer = null
  if (beating) clearInterval(beating)
  beating = null
}

export async function drainJobs(ms = 90_000) {
  startWorker()
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    await tick()
    if (!hasWork() && !current) return
    await new Promise((r) => setTimeout(r, 40))
  }
}

export async function tick() {
  if (looping || current) return
  looping = true
  try {
    const job = await claimNext()
    if (!job) return
    current = job
    await setJobStatus(job, 'running')
    const rec = maybeRun(job.runId)
    if (!rec) {
      await setJobStatus(job, 'failed', { error: 'Run missing' })
      current = null
      return
    }
    const docs = path.join(runDir(job.runId), 'docs')
    const outcome = await runWithLlmContext({ lane: 'batch', runId: job.runId, signal: rec.abort?.signal }, () =>
      executeRun(job.runId, docs),
    )
    const latest = getRun(job.runId)
    if (outcome === 'paused' || ['awaiting_answers', 'awaiting_approval', 'blocked'].includes(latest.summary.status)) {
      await setJobStatus(job, 'paused')
    } else if (latest.summary.status === 'cancelled') {
      await setJobStatus(job, 'cancelled')
    } else if (latest.summary.status === 'failed') {
      await setJobStatus(job, 'failed', { error: latest.events.at(-1)?.message })
    } else {
      await setJobStatus(job, 'done')
    }
  } catch (e) {
    if (current) await setJobStatus(current, 'failed', { error: e instanceof Error ? e.message : String(e) })
  } finally {
    current = null
    looping = false
  }
}
