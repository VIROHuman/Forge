import { api } from '@/api'
import { CountUp } from '@/components/kit/CountUp'
import { SpotlightCard } from '@/components/kit/SpotlightCard'
import { EmptyState, ErrorState } from '@/components/status/EmptyState'
import { StatusBadge } from '@/components/status/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatTs, pct } from '@/lib/utils'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

const FAIL_LABEL: Record<string, string> = {
  retrieval_miss: 'Retrieval miss',
  prompt_defect: 'Prompt defect',
  hallucination: 'Hallucination',
  wrong_refusal: 'Wrong refusal',
}
const COLORS = ['#818cf8', '#22d3ee', '#c084fc', '#f472b6']

export function DashboardPage() {
  const nav = useNavigate()
  const stats = useQuery({ queryKey: ['stats'], queryFn: () => api().getStats(), refetchInterval: 5000 })
  const runs = useQuery({ queryKey: ['runs'], queryFn: () => api().listRuns(), refetchInterval: 5000 })
  const health = useQuery({ queryKey: ['health'], queryFn: () => api().getHealth(), refetchInterval: 15000 })

  if (stats.isLoading || runs.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-3 md:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    )
  }
  if (stats.isError) return <ErrorState message="Could not load dashboard." onRetry={() => stats.refetch()} />

  const s = stats.data!
  const own = (runs.data ?? []).filter((r) => !r.isDemo)
  const failEntries = Object.entries(s.failureTotals)
  const topFail = failEntries.sort((a, b) => b[1] - a[1])[0]
  const insight =
    topFail && topFail[1] > 0
      ? topFail[0] === 'retrieval_miss'
        ? 'Most failures are retrieval misses → consider larger chunk overlap.'
        : `Most remaining failures are ${FAIL_LABEL[topFail[0]] ?? topFail[0]}.`
      : 'Not enough scored failures yet to call a pattern.'

  const pie = failEntries.map(([k, v]) => ({ name: FAIL_LABEL[k] ?? k, value: v }))
  const trend = s.scoreTrend.map((t) => ({
    name: t.name.slice(0, 16),
    baseline: t.baseline != null ? Math.round(t.baseline * 1000) / 10 : null,
    final: t.final != null ? Math.round(t.final * 1000) / 10 : null,
  }))

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Workspace</p>
          <h1 className="font-display text-3xl tracking-tight">Forge the next agent.</h1>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => nav('/app/new')} data-testid="dash-new-run">
            New run
          </Button>
          <Button variant="outline" onClick={() => nav('/app/demos')} data-testid="dash-open-demo">
            Open demo
          </Button>
        </div>
      </div>

      {own.length === 0 ? (
        <EmptyState
          title="Forge your first agent"
          body="A paragraph plus a folder of documents. Demos below show what an honest report looks like."
          actionLabel="Use the HR example brief"
          onAction={() => nav('/app/new')}
          testId="dash-empty"
        />
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi label="Total runs" value={s.totalRuns} />
        <Kpi label="Completed" value={s.completedRuns} />
        <Kpi label="Avg final" value={s.avgFinalScore != null ? s.avgFinalScore * 100 : 0} digits={1} suffix="%" empty={s.avgFinalScore == null} />
        <Kpi
          label="Avg improvement"
          value={s.avgImprovement != null ? s.avgImprovement * 100 : 0}
          digits={1}
          suffix=" pts"
          empty={s.avgImprovement == null}
        />
        <Kpi label="Agents produced" value={s.agentsProduced} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <SpotlightCard className="p-4 lg:col-span-2">
          <h2 className="text-sm font-medium">Score trend</h2>
          <div className="mt-2 h-56">
            <ResponsiveContainer>
              <LineChart data={trend}>
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line type="monotone" dataKey="baseline" stroke="#64748b" dot={false} />
                <Line type="monotone" dataKey="final" stroke="#818cf8" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </SpotlightCard>
        <SpotlightCard className="p-4">
          <h2 className="text-sm font-medium">Failure mix</h2>
          <p className="mt-1 text-xs text-muted-foreground">{insight}</p>
          <div className="mt-2 h-48">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={pie} dataKey="value" nameKey="name" innerRadius={40} outerRadius={70}>
                  {pie.map((_, i) => (
                    <Cell key={i} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </SpotlightCard>
      </div>

      {s.active.length > 0 ? (
        <section>
          <h2 className="mb-3 text-sm font-medium">Active runs</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {s.active.map((a) => (
              <SpotlightCard key={a.runId} className="cursor-pointer p-4" onClick={() => nav(`/app/runs/${a.runId}`)}>
                <p className="font-medium">{a.name}</p>
                <p className="text-xs text-muted-foreground">{a.currentStage}</p>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full bg-gradient-to-r from-indigo-400 to-cyan-300" style={{ width: `${Math.round(a.progress * 100)}%` }} />
                </div>
              </SpotlightCard>
            ))}
          </div>
        </section>
      ) : null}

      <section>
        <h2 className="mb-3 text-sm font-medium">Recent runs</h2>
        <div className="overflow-hidden rounded-[16px] border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Score</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {(runs.data ?? []).slice(0, 8).map((r) => (
                <tr key={r.id} className="border-t border-border/70 hover:bg-muted/30">
                  <td className="px-3 py-2">{r.name}</td>
                  <td className="px-3 py-2">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {r.baselineScore != null ? pct(r.baselineScore) : '—'} → {r.finalScore != null ? pct(r.finalScore) : '—'}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{formatTs(r.createdAt)}</td>
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" variant="ghost" onClick={() => nav(`/app/runs/${r.id}`)}>
                      Open
                    </Button>
                    {r.agentId ? (
                      <Button size="sm" variant="ghost" onClick={() => nav(`/app/chat?agent=${r.agentId}`)}>
                        Chat
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-2">
        <SpotlightCard className="p-4">
          <h2 className="text-sm font-medium">System health</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            DB {health.data?.db ? 'online' : 'offline'} · gen {health.data?.llm.genModel} · judge {health.data?.llm.judgeModel}
          </p>
        </SpotlightCard>
        <SpotlightCard className="p-4">
          <h2 className="text-sm font-medium">Next</h2>
          <p className="mt-2 text-sm text-muted-foreground">Start a run to record pass and fail events from Gemini.</p>
          <Button className="mt-3" size="sm" onClick={() => nav('/app/new')}>
            New run
          </Button>
        </SpotlightCard>
      </section>
    </div>
  )
}

function Kpi({
  label,
  value,
  digits = 0,
  suffix = '',
  empty,
}: {
  label: string
  value: number
  digits?: number
  suffix?: string
  empty?: boolean
}) {
  return (
    <SpotlightCard className="p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-3xl">
        {empty ? '—' : <><CountUp value={value} digits={digits} />{suffix}</>}
      </p>
    </SpotlightCard>
  )
}
