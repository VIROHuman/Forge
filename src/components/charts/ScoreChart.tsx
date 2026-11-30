import { pct } from '@/lib/utils'
import type { Iteration } from '@/api'
import {
  Area,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

export function ScoreChart({ iterations }: { iterations: Iteration[] }) {
  const data = iterations.map((it) => ({
    name: it.n === 0 ? 'Baseline' : `Iter ${it.n}`,
    dev: Math.round(it.devScore * 1000) / 10,
    holdout: Math.round(it.holdoutScore * 1000) / 10,
    overall: Math.round(it.scoreAfter * 1000) / 10,
  }))
  return (
    <div className="h-64 w-full" data-testid="chart-score-trajectory">
      <ResponsiveContainer>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="name" tick={{ fontSize: 12 }} />
          <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} tickFormatter={(v) => `${v}%`} />
          <Tooltip formatter={(v) => `${v}%`} />
          <Legend />
          <Area dataKey="dev" stroke="none" fill="#818cf8" fillOpacity={0.08} />
          <Line type="monotone" dataKey="dev" name="Dev" stroke="#4f46e5" strokeWidth={2} dot />
          <Line type="monotone" dataKey="holdout" name="Holdout" stroke="#0f766e" strokeWidth={2} dot />
          <Line type="monotone" dataKey="overall" name="Overall" stroke="#64748b" strokeDasharray="4 4" />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

export function deltaLabel(before: number | null, after: number) {
  if (before === null) return pct(after)
  const d = after - before
  const sign = d >= 0 ? '+' : ''
  return `${pct(before)} → ${pct(after)} (${sign}${pct(d)})`
}
