import { api, type RunStatus } from '@/api'
import { StatusBadge } from '@/components/status/StatusBadge'
import { EmptyState, ErrorState } from '@/components/status/EmptyState'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { formatTs, pct } from '@/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

const FILTERS: { id: string; label: string; value?: RunStatus }[] = [
  { id: 'all', label: 'All' },
  { id: 'running', label: 'In progress', value: 'running' },
  { id: 'awaiting_answers', label: 'Awaiting answers', value: 'awaiting_answers' },
  { id: 'awaiting_approval', label: 'Awaiting approval', value: 'awaiting_approval' },
  { id: 'blocked', label: 'Blocked', value: 'blocked' },
  { id: 'paused', label: 'Paused', value: 'paused' },
  { id: 'completed', label: 'Completed', value: 'completed' },
  { id: 'failed', label: 'Failed', value: 'failed' },
]

export function RunsPage() {
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const query = useQuery({ queryKey: ['runs'], queryFn: () => api().listRuns(), refetchInterval: 4000 })

  const rows = useMemo(() => {
    let list = query.data ?? []
    if (filter !== 'all') list = list.filter((r) => r.status === filter)
    if (q.trim()) {
      const s = q.toLowerCase()
      list = list.filter((r) => r.name.toLowerCase().includes(s) || r.brief.toLowerCase().includes(s))
    }
    return list
  }, [query.data, filter, q])

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Runs</h1>
        <p className="text-sm text-muted-foreground">Every factory job, including demos and blocked attempts.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="max-w-xs"
          placeholder="Search name or brief"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          data-testid="runs-search"
        />
        {FILTERS.map((f) => (
          <button
            key={f.id}
            data-testid={`runs-filter-${f.id}`}
            onClick={() => setFilter(f.value ?? 'all')}
            className={`rounded-md px-2 py-1 text-xs ${filter === (f.value ?? 'all') ? 'bg-muted font-medium' : 'text-muted-foreground'}`}
          >
            {f.label}
          </button>
        ))}
      </div>
      {query.isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : query.isError ? (
        <ErrorState message="Could not load runs." onRetry={() => query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No runs match"
          body="Start a new run from a brief and a folder of documents."
          actionLabel="New run"
          onAction={() => nav('/app/new')}
        />
      ) : (
        <div className="space-y-2">
          {rows.map((r) => (
            <Card
              key={r.id}
              className="cursor-pointer transition-colors hover:bg-muted/40"
              data-testid={`run-card-${r.id}`}
              onClick={() => nav(`/app/runs/${r.id}`)}
            >
              <CardContent className="flex flex-wrap items-center gap-3 py-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-medium">{r.name}</p>
                    {r.isDemo ? (
                      <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] uppercase" data-testid="badge-demo">
                        Demo
                      </span>
                    ) : null}
                  </div>
                  <p className="truncate text-sm text-muted-foreground">{r.brief}</p>
                </div>
                <StatusBadge status={r.status} />
                <div className="text-right text-sm">
                  {r.baselineScore != null && r.finalScore != null ? (
                    <p>
                      {pct(r.baselineScore)} → {pct(r.finalScore)}
                    </p>
                  ) : (
                    <p className="text-muted-foreground">No score yet</p>
                  )}
                  <p className="text-xs text-muted-foreground">{formatTs(r.createdAt)}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
