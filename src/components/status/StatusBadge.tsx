import type { RunStatus } from '@/api'
import { Badge } from '@/components/ui/badge'

const map: Record<RunStatus, { label: string; tone: 'pass' | 'warn' | 'fail' | 'info' | 'default' }> = {
  queued: { label: 'Queued', tone: 'default' },
  running: { label: 'Running', tone: 'info' },
  awaiting_answers: { label: 'Awaiting answers', tone: 'warn' },
  awaiting_approval: { label: 'Awaiting approval', tone: 'warn' },
  blocked: { label: 'Blocked', tone: 'fail' },
  paused: { label: 'Paused', tone: 'warn' },
  completed: { label: 'Completed', tone: 'pass' },
  failed: { label: 'Failed', tone: 'fail' },
  cancelled: { label: 'Cancelled', tone: 'default' },
}

export function StatusBadge({ status }: { status: RunStatus }) {
  const m = map[status]
  return (
    <Badge tone={m.tone} data-testid={`status-${status}`}>
      {m.label}
    </Badge>
  )
}
