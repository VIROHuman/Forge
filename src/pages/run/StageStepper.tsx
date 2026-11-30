import { STAGE_LABEL, STAGES, type RunStatus, type Stage } from '@/api'
import { cn } from '@/lib/utils'
import { AlertTriangle, Check, Circle, LoaderCircle, OctagonX, X } from 'lucide-react'

function stateOf(stage: Stage, current: Stage, status: RunStatus): 'pending' | 'running' | 'done' | 'warning' | 'blocked' | 'failed' {
  const i = STAGES.indexOf(stage)
  const c = STAGES.indexOf(current)
  if (status === 'blocked' && stage === 'groundability') return 'blocked'
  if (status === 'failed' && stage === current) return 'failed'
  if (status === 'cancelled' && i >= c) return 'pending'
  if (i < c) {
    if (stage === 'groundability' && (status === 'completed' || c > i)) return 'warning'
    return 'done'
  }
  if (i === c) {
    if (status === 'completed') return 'done'
    if (status === 'awaiting_answers' || status === 'awaiting_approval' || status === 'paused') return 'warning'
    if (status === 'blocked') return 'blocked'
    if (status === 'failed') return 'failed'
    return 'running'
  }
  return 'pending'
}

export function StageStepper({
  current,
  status,
  onSelect,
}: {
  current: Stage
  status: RunStatus
  onSelect: (s: Stage) => void
}) {
  return (
    <ol className="sticky top-[52px] z-20 flex gap-1 overflow-x-auto border-b border-border bg-background py-2" data-testid="stage-stepper">
      {STAGES.map((s) => {
        const st = stateOf(s, current, status)
        return (
          <li key={s}>
            <button
              type="button"
              data-testid={`step-${s}`}
              data-state={st}
              onClick={() => onSelect(s)}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2 py-1 text-xs whitespace-nowrap',
                st === 'running' && 'bg-indigo-50 text-primary dark:bg-indigo-950/40 motion-safe:animate-pulse',
                st === 'done' && 'text-foreground',
                st === 'pending' && 'text-muted-foreground',
                st === 'warning' && 'text-warning',
                st === 'blocked' && 'text-danger',
                st === 'failed' && 'text-danger',
              )}
            >
              {st === 'running' ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : null}
              {st === 'done' ? <Check className="h-3.5 w-3.5 text-success" /> : null}
              {st === 'pending' ? <Circle className="h-3.5 w-3.5" /> : null}
              {st === 'warning' ? <AlertTriangle className="h-3.5 w-3.5" /> : null}
              {st === 'blocked' ? <OctagonX className="h-3.5 w-3.5" /> : null}
              {st === 'failed' ? <X className="h-3.5 w-3.5" /> : null}
              {STAGE_LABEL[s]}
            </button>
          </li>
        )
      })}
    </ol>
  )
}
