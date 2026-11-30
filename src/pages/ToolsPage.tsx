import { api } from '@/api'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ErrorState } from '@/components/status/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import { CodeViewer } from '@/components/json/CodeViewer'
import { useQuery } from '@tanstack/react-query'

export function ToolsPage() {
  const tools = useQuery({ queryKey: ['tools'], queryFn: () => api().getTools() })
  const agents = useQuery({ queryKey: ['agents'], queryFn: () => api().listAgents() })

  if (tools.isLoading) return <Skeleton className="h-40" />
  if (tools.isError) return <ErrorState message="Could not load tools." onRetry={() => tools.refetch()} />

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Tools registry</h1>
        <p className="text-sm text-muted-foreground">
          The factory only attaches a tool when the brief and documents justify it. Rejections are evidence, not omissions.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {(tools.data ?? []).map((t) => {
          const usedBy = (agents.data ?? []).filter((a) => a.tools.some((x) => x.name === t.name))
          return (
            <Card key={t.name} data-testid={`tool-${t.name}`}>
              <CardHeader>
                <CardTitle className="font-mono text-sm">{t.name}</CardTitle>
                <CardDescription>{t.description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <CodeViewer value={t.argsSchema} filename={`${t.name}-schema.json`} />
                <div>
                  <p className="mb-1 text-xs font-medium uppercase text-muted-foreground">Used by</p>
                  {usedBy.length ? (
                    <ul className="text-sm">
                      {usedBy.map((a) => (
                        <li key={a.id}>{a.name}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">Not attached to a produced agent yet.</p>
                  )}
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
