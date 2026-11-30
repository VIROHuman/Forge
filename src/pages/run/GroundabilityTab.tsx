import { api } from '@/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { ErrorState } from '@/components/status/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { notify } from '@/lib/notify'

const tone = { supported: 'pass', partial: 'warn', unsupported: 'fail' } as const

export function GroundabilityTab({ runId, blocked }: { runId: string; blocked: boolean }) {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['groundability', runId],
    queryFn: () => api().getGroundability(runId),
    retry: false,
  })
  const resume = useMutation({
    mutationFn: (action: 'narrow' | 'abort') => api().resume(runId, action),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['run', runId] })
      notify.info('Updated.')
    },
    onError: (e: Error) => notify.error(e),
  })

  if (q.isLoading) return <Skeleton className="h-40" />
  if (q.isError) return <ErrorState message="Groundability is not ready yet." onRetry={() => q.refetch()} />
  const g = q.data!
  const verdictTone = g.verdict === 'ok' ? 'pass' : g.verdict === 'warn' ? 'warn' : 'fail'

  return (
    <div className="space-y-4">
      <div
        className="rounded-lg border border-border p-4"
        data-testid="groundability-banner"
        data-verdict={g.verdict}
      >
        <div className="flex items-center gap-2">
          <Badge tone={verdictTone}>{g.verdict}</Badge>
          <p className="text-sm">{g.summary}</p>
        </div>
      </div>
      {blocked || g.verdict === 'blocked' ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-900 dark:bg-red-950/30" data-testid="blocked-panel">
          <p className="font-medium text-danger">ForgeAI will not generate an agent that would have to guess</p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {g.items
              .filter((i) => i.status === 'unsupported')
              .map((i) => (
                <li key={i.topic}>{i.topic}</li>
              ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <Button onClick={() => resume.mutate('narrow')} data-testid="narrow-scope">
              Narrow scope & continue
            </Button>
            <Button variant="danger" onClick={() => resume.mutate('abort')} data-testid="abort-run">
              Abort run
            </Button>
          </div>
        </div>
      ) : null}
      <div className="space-y-2">
        {g.items.map((item) => (
          <Card key={item.topic}>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-sm font-medium">{item.topic}</CardTitle>
                <Badge tone={tone[item.status]} data-testid={`topic-${item.status}`}>
                  {item.status}
                </Badge>
                <Badge tone="outline">{item.decision.replaceAll('_', ' ')}</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              <Progress value={item.score * 100} />
              <p className="text-xs text-muted-foreground">Support score {Math.round(item.score * 100)}% — {item.note}</p>
              <details>
                <summary className="cursor-pointer text-xs text-primary">Evidence</summary>
                <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {item.evidence.length === 0 ? <li>No snippets in the corpus.</li> : null}
                  {item.evidence.map((e, i) => (
                    <li key={i}>
                      <span className="font-medium text-foreground">{e.doc}: </span>
                      {e.snippet}
                    </li>
                  ))}
                </ul>
              </details>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
