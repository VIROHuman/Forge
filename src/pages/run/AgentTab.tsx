import { api, type AgentDefinition, type Change } from '@/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { CodeViewer } from '@/components/json/CodeViewer'
import { FieldDiff } from '@/components/diff/FieldDiff'
import { ErrorState } from '@/components/status/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

export function AgentTab({ runId }: { runId: string }) {
  const versions = useQuery({ queryKey: ['agent-versions', runId], queryFn: () => api().getAgentVersions(runId), retry: false })
  const [a, setA] = useState<number | null>(null)
  const [b, setB] = useState<number | null>(null)
  const [raw, setRaw] = useState(false)
  const list = versions.data ?? []
  const current = list[list.length - 1]
  const left = current ? (list.find((v) => v.version === (a ?? current.version)) ?? current) : undefined
  const right = current ? (list.find((v) => v.version === (b ?? current.version)) ?? current) : undefined
  const diffs = useMemo(() => (left && right ? diffAgents(left, right) : []), [left, right])

  if (versions.isLoading) return <Skeleton className="h-48" />
  if (versions.isError || !current || !left || !right) return <ErrorState message="Agent not generated yet." onRetry={() => versions.refetch()} />

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat title="Model" value={current.model} />
        <Stat title="Chunking" value={`${current.chunking.strategy} · ${current.chunking.size}/${current.chunking.overlap}`} />
        <Stat
          title="Retrieval"
          value={`${current.retrieval.mode} · topK ${current.retrieval.topK} · min ${current.retrieval.minScore} · α ${current.retrieval.hybridAlpha} · rewrite ${current.retrieval.queryRewrite ? 'on' : 'off'}`}
        />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Tools attached</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {current.tools.length === 0 ? <p className="text-muted-foreground">None attached.</p> : null}
          {current.tools.map((t) => (
            <div key={t.name}>
              <span className="font-mono">{t.name}</span>
              <span className="text-muted-foreground"> — {t.justification}</span>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card className="bg-muted/40">
        <CardHeader>
          <CardTitle className="text-muted-foreground">Not attached</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm text-muted-foreground">
          {current.rejectedTools.map((t) => (
            <p key={t.name}>
              <span className="font-mono text-foreground">{t.name}</span> — {t.reason}
            </p>
          ))}
        </CardContent>
      </Card>
      <div className="flex items-center gap-2">
        <Button size="sm" variant={raw ? 'outline' : 'secondary'} onClick={() => setRaw(false)} data-testid="prompt-sections">
          Sections
        </Button>
        <Button size="sm" variant={raw ? 'secondary' : 'outline'} onClick={() => setRaw(true)} data-testid="prompt-raw">
          Raw JSON
        </Button>
      </div>
      {raw ? (
        <CodeViewer value={current} filename={`${current.id}-v${current.version}.json`} />
      ) : (
        <Accordion type="multiple" className="rounded-lg border border-border px-3">
          {Object.entries(current.promptSections).map(([k, v]) => (
            <AccordionItem key={k} value={k}>
              <AccordionTrigger>{k}</AccordionTrigger>
              <AccordionContent>
                <p className="whitespace-pre-wrap text-muted-foreground">{v}</p>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Output contract</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-2 text-sm text-muted-foreground">Citations required: {current.outputContract.requireCitations ? 'yes' : 'no'}</p>
          <CodeViewer value={current.outputContract.schema} filename="output-contract.json" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Versions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {list.map((v) => (
              <Badge key={v.version} tone={v.version === current.version ? 'info' : 'outline'}>
                v{v.version}
              </Badge>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 text-sm">
            <label>
              From{' '}
              <select className="rounded-md border border-border bg-card px-2 py-1" value={left.version} onChange={(e) => setA(Number(e.target.value))} data-testid="diff-from">
                {list.map((v) => (
                  <option key={v.version} value={v.version}>
                    v{v.version}
                  </option>
                ))}
              </select>
            </label>
            <label>
              To{' '}
              <select className="rounded-md border border-border bg-card px-2 py-1" value={right.version} onChange={(e) => setB(Number(e.target.value))} data-testid="diff-to">
                {list.map((v) => (
                  <option key={v.version} value={v.version}>
                    v{v.version}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {left.version === right.version ? (
            <p className="text-sm text-muted-foreground">Pick two versions to see what changed.</p>
          ) : diffs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No field differences.</p>
          ) : (
            <div className="space-y-2">
              {diffs.map((c, i) => (
                <FieldDiff key={i} change={c} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function Stat({ title, value }: { title: string; value: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-muted-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">{value}</CardContent>
    </Card>
  )
}

function diffAgents(a: AgentDefinition, b: AgentDefinition): Change[] {
  const out: Change[] = []
  const paths: [Change['target'], string, unknown, unknown][] = [
    ['retrieval', 'retrieval.topK', a.retrieval.topK, b.retrieval.topK],
    ['retrieval', 'retrieval.minScore', a.retrieval.minScore, b.retrieval.minScore],
    ['retrieval', 'retrieval.queryRewrite', a.retrieval.queryRewrite, b.retrieval.queryRewrite],
    ['retrieval', 'retrieval.hybridAlpha', a.retrieval.hybridAlpha, b.retrieval.hybridAlpha],
  ]
  for (const [target, path, before, after] of paths) {
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      out.push({ target, path, before, after, why: `Changed between v${a.version} and v${b.version}`, addressesCaseIds: [] })
    }
  }
  for (const key of new Set([...Object.keys(a.promptSections), ...Object.keys(b.promptSections)])) {
    if (a.promptSections[key] !== b.promptSections[key]) {
      out.push({
        target: 'prompt',
        path: `promptSections.${key}`,
        before: a.promptSections[key],
        after: b.promptSections[key],
        why: `Prompt section changed in v${b.version}`,
        addressesCaseIds: [],
      })
    }
  }
  return out
}
