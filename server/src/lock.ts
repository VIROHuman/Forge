import type { Response } from 'express'
import { config } from './config.js'
import type { RunRecord } from './db/store.js'
import { sendError } from './http.js'
import { runningJob } from './jobs/queue.js'
import { buildProgress } from './progress.js'
import { maybeRun } from './db/store.js'

export function activeLlmRun(): RunRecord | undefined {
  const job = runningJob()
  if (!job) return undefined
  return maybeRun(job.runId)
}

export function lockMessage() {
  const rec = activeLlmRun()
  if (!rec) return 'The model is busy.'
  const p = rec.progress ?? buildProgress(rec)
  const eta = p.etaSeconds != null ? ` · ~${Math.max(1, Math.round(p.etaSeconds / 60))} min left` : ''
  return `Model is busy running '${rec.summary.name}' (${p.stageLabel}, ${p.stageProgress.unit} ${p.stageProgress.done}/${p.stageProgress.total}${eta}).`
}

export function rejectIfModelBusy(res: Response) {
  if (config.lockMode === 'smart') return false
  const rec = activeLlmRun()
  if (!rec) return false
  const p = rec.progress ?? buildProgress(rec)
  sendError(
    res,
    423,
    'model_busy',
    `Cannot chat while a run is active: ${rec.summary.name} · ${p.stage} · ${Math.round(p.overallPct)}% complete.`,
  )
  return true
}

export function rejectIfRunLocked(rec: RunRecord, res: Response) {
  const active = activeLlmRun()
  if (active && active.summary.id === rec.summary.id && rec.summary.status === 'running') {
    sendError(res, 409, 'run_locked', `Run is locked while stage ${rec.summary.currentStage} is using the model.`)
    return true
  }
  return false
}
