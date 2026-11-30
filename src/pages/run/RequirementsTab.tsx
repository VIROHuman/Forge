import { api, type Requirements, type Topic } from '@/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ErrorState } from '@/components/status/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { notify } from '@/lib/notify'

export function RequirementsTab({ runId, awaiting }: { runId: string; awaiting: boolean }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['requirements', runId], queryFn: () => api().getRequirements(runId) })
  const [draft, setDraft] = useState<Requirements | null>(null)
  useEffect(() => {
    if (q.data) setDraft(q.data)
  }, [q.data])

  const save = useMutation({
    mutationFn: () => api().putRequirements(runId, draft!),
    onSuccess: () => {
      notify.success('Requirements saved.')
      qc.invalidateQueries({ queryKey: ['requirements', runId] })
    },
    onError: (e: Error) => notify.error(e),
  })
  const approve = useMutation({
    mutationFn: () => api().approveRequirements(runId),
    onSuccess: () => {
      notify.success('Approved. Generation continues.')
      qc.invalidateQueries({ queryKey: ['run', runId] })
    },
    onError: (e: Error) => notify.error(e),
  })

  if (q.isLoading) return <Skeleton className="h-48" />
  if (q.isError) return <ErrorState message="Requirements not ready." onRetry={() => q.refetch()} />
  if (!draft) return null

  return (
    <div className="space-y-3 pb-20">
      <Field label="Scope" value={draft.scope} onChange={(v) => setDraft({ ...draft, scope: v })} testId="req-scope" />
      <Field label="Audience" value={draft.audience} onChange={(v) => setDraft({ ...draft, audience: v })} testId="req-audience" />
      <Field label="Tone" value={draft.tone} onChange={(v) => setDraft({ ...draft, tone: v })} testId="req-tone" />
      <ChipList
        title="Must answer"
        items={draft.mustAnswer}
        onChange={(mustAnswer) => setDraft({ ...draft, mustAnswer })}
      />
      <ChipList
        title="Must refuse"
        items={draft.mustRefuse}
        onChange={(mustRefuse) => setDraft({ ...draft, mustRefuse })}
      />
      <Card>
        <CardHeader>
          <CardTitle>Tool needs</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-1">
          {draft.toolNeeds.length ? draft.toolNeeds.map((t) => <Badge key={t}>{t}</Badge>) : <p className="text-sm text-muted-foreground">None</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Assumptions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {draft.assumptions.map((a, i) => (
            <div key={i} className="flex items-start gap-2 text-sm">
              <Badge tone="warn">assumed</Badge>
              <span>{a}</span>
            </div>
          ))}
        </CardContent>
      </Card>
      {awaiting ? (
        <div className="sticky bottom-0 z-20 flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/40" data-testid="approval-bar">
          <p className="text-sm">Review requirements before generation</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => save.mutate()} data-testid="save-requirements">
              Save edits
            </Button>
            <Button onClick={() => approve.mutate()} data-testid="approve-requirements">
              Approve & continue
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="outline" onClick={() => save.mutate()} data-testid="save-requirements">
          Save edits
        </Button>
      )}
    </div>
  )
}

function Field({ label, value, onChange, testId }: { label: string; value: string; onChange: (v: string) => void; testId: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <Textarea className="min-h-[80px]" value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId} />
      </CardContent>
    </Card>
  )
}

function ChipList({ title, items, onChange }: { title: string; items: Topic[]; onChange: (t: Topic[]) => void }) {
  const [text, setText] = useState('')
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="flex flex-wrap gap-1">
          {items.map((t) => (
            <span key={t.id} className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs">
              <input
                className="bg-transparent outline-none"
                value={t.text}
                data-testid={`chip-${t.id}`}
                onChange={(e) => onChange(items.map((x) => (x.id === t.id ? { ...x, text: e.target.value } : x)))}
              />
              <button
                aria-label="Remove"
                data-testid={`chip-remove-${t.id}`}
                onClick={() => onChange(items.filter((x) => x.id !== t.id))}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add topic" data-testid={`chip-add-${title}`} />
          <Button
            variant="outline"
            onClick={() => {
              if (!text.trim()) return
              onChange([...items, { id: `t-${Math.random().toString(36).slice(2, 6)}`, text: text.trim() }])
              setText('')
            }}
          >
            Add
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
