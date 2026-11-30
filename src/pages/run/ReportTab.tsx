import { api } from '@/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ErrorState } from '@/components/status/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import { downloadText, pct } from '@/lib/utils'
import { useQuery } from '@tanstack/react-query'
import Markdown from 'react-markdown'

export function ReportTab({ runId }: { runId: string }) {
  const q = useQuery({ queryKey: ['report', runId], queryFn: () => api().getReport(runId), retry: false })
  if (q.isLoading) return <Skeleton className="h-64" />
  if (q.isError) return <ErrorState message="Report not ready." onRetry={() => q.refetch()} />
  const r = q.data!

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4" data-testid="report-scorecard">
        <Card>
          <CardHeader>
            <CardTitle className="text-muted-foreground">Final score</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{pct(r.finalScore)}</p>
            <p className="text-xs text-muted-foreground">
              95% CI {pct(r.ci95[0])}–{pct(r.ci95[1])}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-muted-foreground">Baseline → final</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">
              {r.iterations[0] ? pct(r.iterations[0].scoreAfter) : '—'} → {pct(r.finalScore)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-muted-foreground">Still failing</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{r.stillFailing.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-muted-foreground">Judge</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm">Calibration {pct(r.judgeCalibration.accuracy)}</p>
            <p className="text-xs text-muted-foreground">{r.judgeCalibration.uncertainCases} uncertain cases</p>
          </CardContent>
        </Card>
      </div>

      <Card className="border-red-200 dark:border-red-900" data-testid="still-failing">
        <CardHeader>
          <CardTitle>What still fails and why</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {r.stillFailing.map((f) => (
            <div key={f.caseId} className="rounded-md bg-red-50 p-3 text-sm dark:bg-red-950/30">
              <div className="flex gap-2">
                <span className="font-mono">{f.caseId}</span>
                <Badge tone="fail">{f.category}</Badge>
              </div>
              <p className="mt-1 text-muted-foreground">{f.why}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {r.suspicionFlags.length ? (
        <div className="space-y-1">
          {r.suspicionFlags.map((s) => (
            <p key={s} className="rounded-md bg-amber-50 px-3 py-2 text-sm text-warning dark:bg-amber-950/30">
              {s}
            </p>
          ))}
        </div>
      ) : null}

      {r.ingestionWarnings?.length ? (
        <div className="space-y-1 text-sm text-warning">
          {r.ingestionWarnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      ) : null}
      {r.nextSteps?.length ? (
        <ul className="list-disc pl-5 text-sm text-muted-foreground">
          {r.nextSteps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      ) : null}
      <p className="text-sm text-muted-foreground">
        Budget {r.budget.tokens.toLocaleString()} tokens, {r.budget.seconds}s
        {r.budget.stoppedEarly ? ` — stopped early${r.budget.reason ? `: ${r.budget.reason}` : ''}` : ''}
      </p>

      {r.tournament ? (
        <Card>
          <CardHeader>
            <CardTitle>Prompt tournament</CardTitle>
          </CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <tbody>
                {r.tournament.candidates.map((c) => (
                  <tr key={c.name} className={c.name === r.tournament?.winner ? 'bg-indigo-50 dark:bg-indigo-950/30' : ''}>
                    <td className="py-1">{c.name}</td>
                    <td>{pct(c.score)}</td>
                    <td>{c.name === r.tournament?.winner ? <Badge tone="info">winner</Badge> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}

      {r.humanBaseline ? (
        <Card>
          <CardHeader>
            <CardTitle>Factory vs human baseline</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p>
              Human {pct(r.humanBaseline.humanScore)} · factory {pct(r.humanBaseline.factoryScore)}
            </p>
            <p className="text-muted-foreground">{r.humanBaseline.notes}</p>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex justify-end">
        <Button variant="outline" data-testid="download-md" onClick={() => downloadText(`report-${runId}.md`, r.markdown, 'text/markdown')}>
          Download .md
        </Button>
      </div>
      <div className="markdown-body rounded-lg border border-border p-4">
        <Markdown>{r.markdown}</Markdown>
      </div>
    </div>
  )
}
