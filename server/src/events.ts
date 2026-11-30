import { addEvent, persistRun, setStatus, type RunRecord } from './db/store.js'
import type { RunEvent, Stage } from './types.js'

export function emit(
  rec: RunRecord,
  stage: Stage,
  message: string,
  level: 'info' | 'warn' | 'error' = 'info',
  data?: unknown,
  type: RunEvent['type'] = 'log',
) {
  const outcome = level === 'error' ? 'fail' : level === 'warn' ? 'fail' : 'pass'
  addEvent(rec.summary.id, { ts: new Date().toISOString(), stage, level, message, data, outcome, type })
  persistRun(rec)
}

export function throwIfStopped(rec: RunRecord) {
  if (rec.killRequested || rec.summary.status === 'cancelled' || rec.summary.status === 'failed' || rec.abort?.signal.aborted) {
    throw new Cancelled()
  }
  if (rec.userPaused || rec.summary.status === 'paused') throw new Paused()
}

export function running(rec: RunRecord, stage: Stage, message: string) {
  throwIfStopped(rec)
  if (!['awaiting_answers', 'awaiting_approval', 'blocked', 'completed', 'failed', 'paused'].includes(rec.summary.status)) {
    setStatus(rec.summary.id, 'running', stage)
  } else {
    rec.summary.currentStage = stage
  }
  emit(rec, stage, message)
}

export class Cancelled extends Error {
  constructor() {
    super('Run cancelled')
    this.name = 'Cancelled'
  }
}

export class Paused extends Error {
  constructor() {
    super('Run paused')
    this.name = 'Paused'
  }
}
