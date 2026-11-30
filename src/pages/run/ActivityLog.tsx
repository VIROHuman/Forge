import type { RunEvent } from '@/api'
import { Button } from '@/components/ui/button'
import { formatClock } from '@/lib/utils'
import { Pause, Play } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

export function ActivityLog({
  events,
  paused,
  onTogglePause,
  connected,
}: {
  events: RunEvent[]
  paused: boolean
  onTogglePause: () => void
  connected: boolean
}) {
  const [open, setOpen] = useState(true)
  const [filter, setFilter] = useState<'all' | 'pass' | 'fail'>('all')
  const end = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => {
    return events.filter((e) => {
      const outcome = e.outcome ?? (e.level === 'error' || e.level === 'warn' ? 'fail' : 'pass')
      if (filter === 'all') return true
      return outcome === filter
    })
  }, [events, filter])
  const passed = events.filter((e) => (e.outcome ?? (e.level === 'error' || e.level === 'warn' ? 'fail' : 'pass')) === 'pass').length
  const failed = events.length - passed

  useEffect(() => {
    if (!paused && open) end.current?.scrollIntoView({ block: 'end' })
  }, [rows, paused, open])

  return (
    <div className="rounded-lg border border-border bg-card" data-testid="activity-log">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <button className="text-sm font-medium" onClick={() => setOpen((v) => !v)} data-testid="log-toggle">
          Live activity {open ? '▾' : '▸'}
        </button>
        <span className="text-xs text-muted-foreground">{connected ? 'connected' : 'reconnecting…'}</span>
        <span className="text-xs text-success">{passed} passed</span>
        <span className="text-xs text-danger">{failed} failed</span>
        <div className="flex gap-1 text-xs">
          {(['all', 'pass', 'fail'] as const).map((f) => (
            <button
              key={f}
              className={`rounded-md px-2 py-0.5 ${filter === f ? 'bg-muted font-medium' : 'text-muted-foreground'}`}
              onClick={() => setFilter(f)}
            >
              {f === 'all' ? 'All' : f === 'pass' ? 'Passed' : 'Failed'}
            </button>
          ))}
        </div>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onTogglePause} data-testid="log-pause">
          {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          {paused ? 'Resume log' : 'Pause log'}
        </Button>
      </div>
      {open ? (
        <div className="max-h-56 overflow-auto p-2 font-mono text-xs">
          {rows.length === 0 ? <p className="p-2 text-muted-foreground">No events yet.</p> : null}
          {rows.map((e, i) => {
            const outcome = e.outcome ?? (e.level === 'error' || e.level === 'warn' ? 'fail' : 'pass')
            return (
              <div key={i} className="flex gap-2 py-0.5" data-testid={`log-${e.level}`} data-outcome={outcome}>
                <span className="text-muted-foreground">{formatClock(e.ts)}</span>
                <span className={`w-12 shrink-0 uppercase ${outcome === 'fail' ? 'text-danger' : 'text-success'}`}>
                  {outcome}
                </span>
                <span className="w-24 shrink-0 text-muted-foreground">{e.stage}</span>
                <span className={outcome === 'fail' ? 'text-danger' : 'text-foreground'}>{e.message}</span>
              </div>
            )
          })}
          <div ref={end} />
        </div>
      ) : null}
    </div>
  )
}
