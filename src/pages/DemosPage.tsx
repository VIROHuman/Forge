import { api } from '@/api'
import { EmptyState, ErrorState } from '@/components/status/EmptyState'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { pct } from '@/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'

export function DemosPage() {
  const nav = useNavigate()
  const runs = useQuery({ queryKey: ['runs'], queryFn: () => api().listRuns() })
  const completed = (runs.data ?? []).filter((r) => r.status === 'completed')

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-3xl">Runs gallery</h1>
        <p className="text-sm text-muted-foreground">Completed factory runs from this workspace. Start a new run to record pass and fail events.</p>
      </div>
      {runs.isLoading ? (
        <Skeleton className="h-40" />
      ) : runs.isError ? (
        <ErrorState message="Could not load runs." onRetry={() => runs.refetch()} />
      ) : completed.length === 0 ? (
        <EmptyState
          title="No completed runs yet"
          body="Forge an agent from a brief and documents. Passed and failed stage events will show on the run page."
          actionLabel="New run"
          onAction={() => nav('/app/new')}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {completed.map((d) => (
            <Card key={d.id}>
              <CardHeader>
                <CardTitle>{d.name}</CardTitle>
                <CardDescription>{d.brief.slice(0, 160)}</CardDescription>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <p className="text-sm">
                  Final score <span className="font-semibold">{d.finalScore != null ? pct(d.finalScore) : '—'}</span>
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => nav(`/app/runs/${d.id}`)}>
                    Open run
                  </Button>
                  {d.agentId ? (
                    <Button onClick={() => nav(`/app/chat?agent=${d.agentId}`)}>Chat</Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
