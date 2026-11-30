import type { DocInfo, RunSummary } from '@/api'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { api } from '@/api'
import { useRef, useState } from 'react'
import { notify } from '@/lib/notify'
import { useNavigate } from 'react-router-dom'

export function OverviewTab({
  summary,
  docs,
}: {
  summary: RunSummary
  docs: DocInfo[]
}) {
  const nav = useNavigate()
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Brief</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">{summary.brief}</CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Documents</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {docs.map((d) => (
            <div key={d.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{d.filename}</span>
              <Badge tone="outline">{d.type}</Badge>
              <span className="text-muted-foreground">
                {d.chunks} chunks{d.pages ? ` · ${d.pages} pages` : ''}
              </span>
              <p className="w-full text-xs text-muted-foreground">{d.summary}</p>
              {d.unreadable ? <Badge tone="outline">unreadable</Badge> : null}
              {d.warnings?.map((w) => (
                <p key={w} className="w-full text-xs text-warning">
                  {w}
                </p>
              ))}
            </div>
          ))}
        </CardContent>
      </Card>
      {summary.status === 'completed' ? (
        <Card data-testid="regression-panel">
          <CardHeader>
            <CardTitle>
              Regression mode <span className="text-[10px] uppercase text-muted-foreground">stretch</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-muted-foreground">
              Upload changed documents. The factory re-runs the eval set and lists cases that passed before and fail now.
            </p>
            <input
              ref={ref}
              type="file"
              multiple
              className="hidden"
              onChange={async (e) => {
                const files = [...(e.target.files ?? [])]
                if (!files.length) return
                setBusy(true)
                try {
                  const { runId } = await api().startRegression(summary.id, files)
                  notify.success('Regression run started.')
                  nav(`/app/runs/${runId}`)
                } catch (err) {
                  notify.error(err, 'Regression failed')
                } finally {
                  setBusy(false)
                }
              }}
            />
            <Button variant="outline" disabled={busy} onClick={() => ref.current?.click()} data-testid="regression-upload">
              Upload changed docs
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
