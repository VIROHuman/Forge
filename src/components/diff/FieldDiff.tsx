import { Badge } from '@/components/ui/badge'
import { stringifyPretty } from '@/lib/utils'
import type { Change } from '@/api'

export function FieldDiff({ change }: { change: Change }) {
  const before = typeof change.before === 'string' ? change.before : stringifyPretty(change.before)
  const after = typeof change.after === 'string' ? change.after : stringifyPretty(change.after)
  return (
    <div className="rounded-md border border-border p-3 text-sm">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <Badge tone="outline">{change.target}</Badge>
        <code className="text-xs text-muted-foreground">{change.path}</code>
      </div>
      <p className="mb-2 text-muted-foreground">{change.why}</p>
      <div className="grid gap-2 md:grid-cols-2">
        <pre className="whitespace-pre-wrap rounded-md bg-red-50 p-2 text-xs text-danger dark:bg-red-950/30">{before}</pre>
        <pre className="whitespace-pre-wrap rounded-md bg-emerald-50 p-2 text-xs text-success dark:bg-emerald-950/30">{after}</pre>
      </div>
    </div>
  )
}
