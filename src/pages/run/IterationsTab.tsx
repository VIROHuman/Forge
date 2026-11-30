import { api } from '@/api'
import { CategoryBars, FailureStack } from '@/components/charts/CategoryBars'
import { ScoreChart, deltaLabel } from '@/components/charts/ScoreChart'
import { FieldDiff } from '@/components/diff/FieldDiff'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ErrorState } from '@/components/status/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import { pct } from '@/lib/utils'
import { useQuery } from '@tanstack/react-query'

export function IterationsTab({ runId }: { runId: string }) {
  const q = useQuery({ queryKey: ['iterations', runId], queryFn: () => api().getIterations(runId), retry: false })
  if (q.isLoading) return <Skeleton className="h-64" />
  if (q.isError) return <ErrorState message="Iterations not ready." onRetry={() => q.refetch()} />
  const items = q.data ?? []
  if (!items.length) return <ErrorState message="No iterations yet." />
  const last = items[items.length - 1]

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Score trajectory</CardTitle>
        </CardHeader>
        <CardContent>
          <ScoreChart iterations={items} />
        </CardContent>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Score by category (latest)</CardTitle>
          </CardHeader>
          <CardContent>
            <CategoryBars iteration={last} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Failure categories</CardTitle>
          </CardHeader>
          <CardContent>
            <FailureStack iterations={items} />
          </CardContent>
        </Card>
      </div>
      <div className="space-y-3">
        {items.map((it) => (
          <Card key={it.n} data-testid={`iteration-${it.n}`}>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>{it.n === 0 ? 'Baseline' : `Iteration ${it.n}`}</CardTitle>
                <Badge
                  tone={it.status === 'accepted' ? 'pass' : it.status === 'reverted' ? 'warn' : 'outline'}
                  data-testid={`iter-status-${it.status}`}
                >
                  {it.status}
                </Badge>
                <span className={`text-sm ${it.scoreBefore != null && it.scoreAfter < it.scoreBefore ? 'text-danger' : 'text-success'}`}>
                  {deltaLabel(it.scoreBefore, it.scoreAfter)}
                </span>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                Dev {pct(it.devScore)} · holdout {pct(it.holdoutScore)} · {it.tokens.toLocaleString()} tokens · {(it.latencyMs / 1000).toFixed(1)}s
              </p>
              <p className="text-xs text-muted-foreground">
                Failures: retrieval {it.failureCounts.retrieval_miss ?? 0}, prompt {it.failureCounts.prompt_defect ?? 0}, hallucination{' '}
                {it.failureCounts.hallucination ?? 0}, wrong refusal {it.failureCounts.wrong_refusal ?? 0}
              </p>
              {it.note ? <p>{it.note}</p> : null}
              {it.status === 'reverted' ? (
                <p className="rounded-md bg-amber-50 p-2 text-warning dark:bg-amber-950/30">This iteration was reverted. Its prompt/retrieval changes were not kept.</p>
              ) : null}
              {it.changes.map((c, i) => (
                <div key={i} className="space-y-1">
                  <FieldDiff change={c} />
                  <div className="flex flex-wrap gap-1">
                    {c.addressesCaseIds.map((id) => (
                      <Badge key={id} tone="outline">
                        {id}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
              {it.regressions.length ? (
                <div className="rounded-md border border-red-200 p-3 dark:border-red-900" data-testid="regressions">
                  <p className="font-medium text-danger">Regressions (pass → fail)</p>
                  <p className="text-sm">{it.regressions.join(', ')}</p>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
