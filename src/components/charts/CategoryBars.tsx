import type { Iteration } from '@/api'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

export function CategoryBars({ iteration }: { iteration: Iteration }) {
  const data = Object.entries(iteration.byCategory).map(([k, v]) => ({
    category: k,
    score: Math.round(v * 1000) / 10,
  }))
  return (
    <div className="h-56 w-full" data-testid="chart-category">
      <ResponsiveContainer>
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="category" tick={{ fontSize: 12 }} />
          <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
          <Tooltip formatter={(v) => `${v}%`} />
          <Bar dataKey="score" fill="#4f46e5" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function FailureStack({ iterations }: { iterations: Iteration[] }) {
  const data = iterations.map((it) => ({
    name: it.n === 0 ? 'Baseline' : `Iter ${it.n}`,
    ...it.failureCounts,
  }))
  return (
    <div className="h-56 w-full" data-testid="chart-failures">
      <ResponsiveContainer>
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="name" tick={{ fontSize: 12 }} />
          <YAxis allowDecimals={false} />
          <Tooltip />
          <Legend />
          <Bar dataKey="retrieval_miss" stackId="a" fill="#6366f1" name="Retrieval miss" />
          <Bar dataKey="prompt_defect" stackId="a" fill="#d97706" name="Prompt defect" />
          <Bar dataKey="hallucination" stackId="a" fill="#b91c1c" name="Hallucination" />
          <Bar dataKey="wrong_refusal" stackId="a" fill="#0f766e" name="Wrong refusal" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
