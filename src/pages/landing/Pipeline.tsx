import { prefersReducedMotion } from '@/lib/motion'
import { useEffect, useState } from 'react'

const STAGES = [
  { id: 'intake', label: 'Intake', cap: 'Parse and profile the folder.' },
  { id: 'clarify', label: 'Clarify', cap: 'At most five questions, or unattended defaults.' },
  { id: 'ground', label: 'Groundability', cap: 'Refuse to guess on unsupported topics.' },
  { id: 'generate', label: 'Generate', cap: 'Sectioned prompt, conservative tools.' },
  { id: 'evals', label: 'Evals', cap: 'Generated cases from the documents.' },
  { id: 'judge', label: 'Judge', cap: 'Deterministic veto, then LLM residual.' },
  { id: 'optimize', label: 'Optimize', cap: 'At most three targeted patches.' },
  { id: 'report', label: 'Report', cap: 'What still fails, with a CI.' },
  { id: 'run', label: 'Run', cap: 'Generic runner, CLI or HTTP.' },
]

export function Pipeline() {
  const reduce = prefersReducedMotion()
  const [active, setActive] = useState(0)
  useEffect(() => {
    if (reduce) return
    const t = setInterval(() => setActive((i) => (i + 1) % STAGES.length), 1400)
    return () => clearInterval(t)
  }, [reduce])

  return (
    <ol className="relative grid gap-3 md:grid-cols-4" data-testid="pipeline-visual">
      <div className="pointer-events-none absolute left-4 right-4 top-5 hidden h-px bg-gradient-to-r from-indigo-500/0 via-violet-400/50 to-cyan-300/0 md:block" />
      {STAGES.map((s, i) => (
        <li
          key={s.id}
          className={`relative rounded-[16px] border bg-card/60 p-4 transition-colors ${i === active ? 'border-indigo-400/50' : 'border-border/70'}`}
          title={s.cap}
        >
          <span
            className={`mb-2 inline-flex h-3 w-3 rounded-full ${i === active ? 'bg-indigo-400 shadow-[0_0_12px_rgba(129,140,248,0.8)]' : 'bg-muted-foreground/40'}`}
          />
          <p className="text-sm font-medium">{s.label}</p>
          <p className="mt-1 text-xs text-muted-foreground">{s.cap}</p>
        </li>
      ))}
    </ol>
  )
}
