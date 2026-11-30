import { api, type CaseResult, type EvalCase } from '@/api'
import { PROMPT_TEMPLATES } from '@/api/mockData'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ErrorState } from '@/components/status/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

export function EvalTab({ runId }: { runId: string }) {
  const [category, setCategory] = useState('')
  const [split, setSplit] = useState('')
  const [q, setQ] = useState('')
  const [iter, setIter] = useState<number | undefined>(undefined)
  const [open, setOpen] = useState<EvalCase | null>(null)
  const [promptId, setPromptId] = useState<string | null>(null)

  const evals = useQuery({
    queryKey: ['evals', runId, category, split],
    queryFn: () => api().getEvals(runId, { category: category || undefined, split: split || undefined }),
    retry: false,
  })
  const results = useQuery({
    queryKey: ['results', runId, iter],
    queryFn: () => api().getResults(runId, iter),
    retry: false,
  })
  const report = useQuery({ queryKey: ['report', runId], queryFn: () => api().getReport(runId), retry: false })

  const byCase = useMemo(() => {
    const m = new Map<string, CaseResult>()
    for (const r of results.data ?? []) m.set(r.caseId, r)
    return m
  }, [results.data])

  if (evals.isLoading) return <Skeleton className="h-48" />
  if (evals.isError) return <ErrorState message="Eval set not ready." onRetry={() => evals.refetch()} />

  const rows = (evals.data ?? []).filter((c) => !q || c.question.toLowerCase().includes(q.toLowerCase()) || c.id.includes(q))
  const total = evals.data ?? []
  const counts = {
    answerable: total.filter((c) => c.category === 'answerable').length,
    out_of_scope: total.filter((c) => c.category === 'out_of_scope').length,
    edge: total.filter((c) => c.category === 'edge').length,
    dev: total.filter((c) => c.split === 'dev').length,
    holdout: total.filter((c) => c.split === 'holdout').length,
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3 text-sm">
        <span data-testid="eval-total">{total.length} cases</span>
        <span>answerable {counts.answerable}</span>
        <span>out-of-scope {counts.out_of_scope}</span>
        <span>edge {counts.edge}</span>
        <span>dev {counts.dev} / holdout {counts.holdout}</span>
      </div>
      {report.data?.coverage ? (
        <div className="rounded-md border border-border p-3 text-xs" data-testid="coverage-matrix">
          <p className="mb-1 font-medium">Requirement coverage</p>
          {report.data.coverage.topics.map((t) => (
            <p key={t.topic}>
              {t.topic}: {t.cases} cases · {(t.passRate * 100).toFixed(0)}%{t.cases === 0 ? ' · gap' : ''}
            </p>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} data-testid="eval-search" />
        <select className="h-9 rounded-md border border-border bg-card px-2 text-sm" value={category} onChange={(e) => setCategory(e.target.value)} data-testid="eval-category">
          <option value="">All categories</option>
          <option value="answerable">answerable</option>
          <option value="out_of_scope">out_of_scope</option>
          <option value="edge">edge</option>
        </select>
        <select className="h-9 rounded-md border border-border bg-card px-2 text-sm" value={split} onChange={(e) => setSplit(e.target.value)} data-testid="eval-split">
          <option value="">All splits</option>
          <option value="dev">dev</option>
          <option value="holdout">holdout</option>
        </select>
        <select
          className="h-9 rounded-md border border-border bg-card px-2 text-sm"
          value={iter ?? ''}
          onChange={(e) => setIter(e.target.value === '' ? undefined : Number(e.target.value))}
          data-testid="eval-iteration"
        >
          <option value="">Latest iteration</option>
          <option value="0">0 baseline</option>
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">3</option>
        </select>
      </div>
      <div className="overflow-auto rounded-lg border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2">ID</th>
              <th className="px-3 py-2">Category</th>
              <th className="px-3 py-2">Subtype</th>
              <th className="px-3 py-2">Split</th>
              <th className="px-3 py-2">Result</th>
              <th className="px-3 py-2">Prompt</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const r = byCase.get(c.id)
              return (
                <tr
                  key={c.id}
                  className="cursor-pointer border-t border-border hover:bg-muted/50"
                  data-testid={`eval-row-${c.id}`}
                  onClick={() => setOpen(c)}
                >
                  <td className="px-3 py-2 font-mono text-xs">{c.id}</td>
                  <td className="px-3 py-2">{c.category}</td>
                  <td className="px-3 py-2">{c.subtype}</td>
                  <td className="px-3 py-2">{c.split}</td>
                  <td className="px-3 py-2">
                    {r ? (
                      <Badge tone={r.pass ? 'pass' : 'fail'} data-testid={r.pass ? 'case-pass' : 'case-fail'}>
                        {r.pass ? 'pass' : 'fail'}
                      </Badge>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <button
                      className="text-xs text-primary"
                      data-testid={`prompt-link-${c.id}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        setPromptId(c.generationPromptId)
                      }}
                    >
                      Generated by prompt: {c.generationPromptId}
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Sheet open={!!open} onOpenChange={() => setOpen(null)}>
        <SheetContent>
          {open ? (
            <>
              <SheetHeader>
                <SheetTitle>{open.id}</SheetTitle>
                <p className="text-sm text-muted-foreground">{open.question}</p>
              </SheetHeader>
              <div className="space-y-3 overflow-auto p-4 text-sm">
                <p>
                  Expected: {open.expected.behavior}
                  {open.expected.tool ? ` · tool ${open.expected.tool}` : ''}
                </p>
                <p>Sources: {open.expected.sources.join(', ') || '—'}</p>
                <p>Key facts: {open.expected.keyFacts.join('; ') || '—'}</p>
                {open.expected.evidence.map((e, i) => (
                  <p key={i} className="text-muted-foreground">
                    {e.doc}: “{e.quote}”
                  </p>
                ))}
                {(() => {
                  const r = byCase.get(open.id)
                  if (!r) return <p className="text-muted-foreground">No result for this iteration.</p>
                  return (
                    <div className="space-y-2 rounded-md border border-border p-3">
                      <div className="flex gap-2">
                        <Badge tone={r.pass ? 'pass' : 'fail'}>{r.pass ? 'pass' : 'fail'}</Badge>
                        {r.refused ? <Badge tone="fail">Refused</Badge> : null}
                        {r.judgeUncertain ? <Badge tone="warn">judge uncertain</Badge> : null}
                        {r.failureCategory ? <Badge tone="outline">{r.failureCategory}</Badge> : null}
                      </div>
                      <p>{r.answer}</p>
                      <p className="text-xs text-muted-foreground">{r.judgeNotes}</p>
                      {r.citations.map((c, i) => (
                        <p key={i} className="text-xs">
                          {c.source}: {c.quote}
                        </p>
                      ))}
                      {r.retrieved.map((c) => (
                        <p key={c.chunkId} className="text-xs text-muted-foreground">
                          retrieved {c.doc} {c.chunkId} ({c.score})
                        </p>
                      ))}
                      {r.toolCalls.map((t, i) => (
                        <pre key={i} className="text-xs">
                          {t.tool} {JSON.stringify(t.args)} → {JSON.stringify(t.result)}
                        </pre>
                      ))}
                    </div>
                  )
                })()}
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
      <Dialog open={!!promptId} onOpenChange={() => setPromptId(null)}>
        <DialogContent>
          <DialogTitle>{promptId}</DialogTitle>
          <p className="mt-2 text-sm">{PROMPT_TEMPLATES[promptId ?? '']?.name}</p>
          <pre className="mt-2 whitespace-pre-wrap rounded-md bg-muted p-3 text-xs">{PROMPT_TEMPLATES[promptId ?? '']?.template ?? promptId}</pre>
          <Button className="mt-3" variant="outline" onClick={() => setPromptId(null)}>
            Close
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  )
}
