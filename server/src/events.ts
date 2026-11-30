import { addEvent, persistRun, setStatus, type RunRecord } from './db/store.js'
import type { Stage } from './types.js'

export function emit(
  rec: RunRecord,
  stage: Stage,
  message: string,
  level: 'info' | 'warn' | 'error' = 'info',
  data?: unknown,
) {
  const outcome = level === 'error' ? 'fail' : level === 'warn' ? 'fail' : 'pass'
  addEvent(rec.summary.id, { ts: new Date().toISOString(), stage, level, message, data, outcome })
  persistRun(rec)
}

export function running(rec: RunRecord, stage: Stage, message: string) {
  if (rec.summary.status === 'cancelled') throw new Cancelled()
  if (!['awaiting_answers', 'awaiting_approval', 'blocked', 'completed', 'failed'].includes(rec.summary.status)) {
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
