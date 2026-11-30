import type { RunRecord } from './db/store.js'
import { queuePosition } from './jobs/queue.js'
import type { RunProgress, Stage } from './types.js'

export const STAGE_WEIGHTS: Record<Stage, number> = {
  intake: 8,
  clarify: 2,
  requirements: 2,
  groundability: 8,
  generation: 10,
  evalgen: 15,
  baseline: 20,
  iteration: 36,
  report: 5,
}

const ORDER: Stage[] = [
  'intake',
  'clarify',
  'requirements',
  'groundability',
  'generation',
  'evalgen',
  'baseline',
  'iteration',
  'report',
]

const TOTAL = Object.values(STAGE_WEIGHTS).reduce((a, b) => a + b, 0)

export function overallPct(stage: Stage, fraction: number, skippedIters = 0) {
  let acc = 0
  for (const s of ORDER) {
    if (s === stage) {
      acc += STAGE_WEIGHTS[s] * Math.min(1, Math.max(0, fraction))
      break
    }
    acc += STAGE_WEIGHTS[s]
  }
  if (stage !== 'iteration' && ORDER.indexOf(stage) > ORDER.indexOf('iteration')) {
    /* already counted */
  } else if (skippedIters > 0 && stage === 'report') {
    acc += 0
  }
  return Math.min(99.5, Math.round((acc / TOTAL) * 1000) / 10)
}

export function buildProgress(rec: RunRecord, extra?: Partial<RunProgress>): RunProgress {
  const stage = rec.summary.currentStage
  const sp = extra?.stageProgress ?? rec.progress?.stageProgress ?? { done: 0, total: 1, unit: 'steps' }
  const frac = sp.total ? sp.done / sp.total : 0
  const prev = rec.progress?.overallPct ?? 0
  const next = Math.max(prev, overallPct(stage, frac))
  const paused =
    rec.summary.status === 'awaiting_answers' ||
    rec.summary.status === 'awaiting_approval' ||
    rec.summary.status === 'blocked' ||
    rec.summary.status === 'paused'
      ? { reason: rec.summary.status as 'awaiting_answers' | 'awaiting_approval' | 'blocked' | 'paused' }
      : null
  const frozen = ['failed', 'cancelled', 'completed', 'paused', 'awaiting_answers', 'awaiting_approval', 'blocked'].includes(
    rec.summary.status,
  )
  const liveElapsed = rec.budget
    ? rec.budget.seconds()
    : Math.max(0, (Date.now() - new Date(rec.summary.createdAt).getTime() - (rec.humanWaitMs ?? 0)) / 1000)
  if (frozen) {
    rec.budget?.pauseClock()
    if (rec.elapsedFrozen == null) rec.elapsedFrozen = liveElapsed
  }
  const elapsed = frozen ? rec.elapsedFrozen! : liveElapsed
  const progress: RunProgress = {
    runId: rec.summary.id,
    status: rec.summary.status,
    stage,
    stageLabel: stage,
    stageProgress: sp,
    overallPct: rec.summary.status === 'completed' ? 100 : rec.summary.status === 'queued' ? 0 : next,
    elapsedSeconds: Math.round(elapsed),
    etaSeconds: extra?.etaSeconds !== undefined ? extra.etaSeconds : rec.progress?.etaSeconds ?? null,
    currentActivity: extra?.currentActivity ?? rec.progress?.currentActivity ?? rec.summary.status,
    queuePosition: rec.summary.status === 'queued' ? queuePosition(rec.summary.id) : null,
    paused,
    liveTally: extra?.liveTally ?? rec.progress?.liveTally,
  }
  rec.progress = progress
  return progress
}
