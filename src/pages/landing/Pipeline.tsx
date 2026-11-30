const STAGES = [
  { id: 'intake', label: 'Intake', cap: 'Parse and profile the folder.' },
  { id: 'clarify', label: 'Clarify', cap: 'At most five questions, or unattended defaults.' },
  { id: 'ground', label: 'Groundability', cap: 'Refuse to guess on unsupported topics.' },
  { id: 'generate', label: 'Generate', cap: 'Sectioned prompt, conservative tools.' },
  { id: 'eval', label: 'Eval & judge', cap: 'Cases from the documents, then a defended score.' },
  { id: 'ship', label: 'Optimize & report', cap: 'Targeted patches, then an honest quality report.' },
]

export function Pipeline() {
  return (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="pipeline-visual">
      {STAGES.map((s) => (
        <li key={s.id} className="rounded-[16px] border border-border/70 bg-card/60 p-4" title={s.cap}>
          <span className="mb-2 inline-flex h-2.5 w-2.5 rounded-full bg-indigo-400/70" />
          <p className="text-sm font-medium">{s.label}</p>
          <p className="mt-1 text-xs text-muted-foreground">{s.cap}</p>
        </li>
      ))}
    </ol>
  )
}
