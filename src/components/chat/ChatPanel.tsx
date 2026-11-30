import { api, type AgentDefinition, type ChatResponse } from '@/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { EmptyState, ErrorState } from '@/components/status/EmptyState'
import { cn } from '@/lib/utils'
import { Copy, LoaderCircle, Trash2, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { notify } from '@/lib/notify'
import { lockTooltip, useSystemStatus } from '@/hooks/useSystemStatus'
import { Link } from 'react-router-dom'

type Msg = { role: 'user' | 'assistant'; text?: string; resp?: ChatResponse }

export function ChatPanel({
  agents,
  initialAgentId,
  suggested,
}: {
  agents: AgentDefinition[]
  initialAgentId?: string
  suggested?: string[]
}) {
  const unique = useMemo(() => {
    const map = new Map<string, AgentDefinition>()
    for (const a of agents) map.set(a.id, a)
    return [...map.values()]
  }, [agents])

  const [agentId, setAgentId] = useState(initialAgentId ?? unique[0]?.id ?? '')
  const [adhoc, setAdhoc] = useState<File | null>(null)
  const [adhocDocs, setAdhocDocs] = useState<File[]>([])
  const [sessionId, setSessionId] = useState<string | undefined>()
  const [input, setInput] = useState('')
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const sys = useSystemStatus()
  const lockHint = lockTooltip(sys.data)
  const chatLocked = Boolean(sys.data?.lockMode === 'strict' && sys.data.llm.busy)
  const [notifyReady, setNotifyReady] = useState(false)
  const agent = unique.find((a) => a.id === agentId)

  const suggestions =
    suggested ??
    (agent?.id.includes('ship')
      ? ['What is part SP-4412-B?', 'Will storms delay air freight into Rotterdam?', 'Approve PO-8841 for the impeller.']
      : [
          'How many days of annual leave do full-time shore staff get?',
          'What is the salary band for a Shore Planner grade 4?',
          'When do I need a fit note?',
        ])

  async function send(text: string) {
    const message = text.trim()
    if (!message) return
    if (chatLocked) {
      notify.error(lockHint || 'Model is busy')
      return
    }
    setInput('')
    setErr(null)
    setMsgs((m) => [...m, { role: 'user', text: message }])
    setBusy(true)
    try {
      let resp: ChatResponse
      if (adhoc) {
        resp = await api().chatAdhoc(adhoc, adhocDocs, message)
      } else {
        if (!agentId) throw new Error('Pick an agent or load a definition.')
        resp = await api().chat(agentId, { sessionId, message })
      }
      setSessionId(resp.sessionId)
      setMsgs((m) => [...m, { role: 'assistant', resp }])
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Chat failed'
      setErr(msg)
      notify.error(e, 'Chat failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
      <div className="flex min-h-[520px] flex-col rounded-lg border border-border bg-card">
        {chatLocked ? (
          <div className="border-b border-border bg-muted/50 px-3 py-2 text-sm">
            Chat is paused. {lockHint}{' '}
            {sys.data?.llm.activeRunId ? (
              <Link className="underline" to={`/app/runs/${sys.data.llm.activeRunId}`}>
                Open active run
              </Link>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              className="ml-2"
              onClick={() => {
                setNotifyReady(true)
                if (typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission()
                notify.info('You will be notified when the model is free.')
              }}
            >
              Notify me when ready
            </Button>
          </div>
        ) : notifyReady ? (
          <div className="border-b border-border px-3 py-2 text-xs text-success">Model is free. Chat is enabled.</div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <select
            className="h-9 min-w-[220px] rounded-md border border-border bg-card px-2 text-sm"
            value={agentId}
            onChange={(e) => {
              setAgentId(e.target.value)
              setAdhoc(null)
              setMsgs([])
              setSessionId(undefined)
            }}
            data-testid="agent-picker"
          >
            <option value="">Select a produced agent</option>
            {unique.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} data-testid="load-definition">
            <Upload className="h-3.5 w-3.5" />
            Load a definition
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) {
                setAdhoc(f)
                notify.info(`Loaded ${f.name}`)
              }
            }}
          />
          {adhoc ? <span className="text-xs text-muted-foreground">{adhoc.name}</span> : null}
          {adhoc ? (
            <label className="text-xs text-muted-foreground">
              Optional docs
              <input
                type="file"
                multiple
                className="ml-2 text-xs"
                data-testid="adhoc-docs"
                onChange={(e) => setAdhocDocs([...(e.target.files ?? [])])}
              />
            </label>
          ) : null}
          <div className="ml-auto flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => setMsgs([])} data-testid="clear-chat">
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </Button>
          </div>
        </div>
        <div className="flex-1 space-y-3 overflow-auto p-4" data-testid="chat-log">
          {msgs.length === 0 ? (
            <EmptyState title="No messages yet" body="Ask something the documents can support. Include a refusal case from the eval set to see the contract." />
          ) : null}
          {msgs.map((m, i) =>
            m.role === 'user' ? (
              <div key={i} className="ml-12 rounded-lg bg-muted px-3 py-2 text-sm" data-testid="msg-user">
                {m.text}
              </div>
            ) : (
              <AssistantMsg key={i} resp={m.resp!} />
            ),
          )}
          {busy ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="typing">
              <LoaderCircle className="h-4 w-4 animate-spin" />
              Answering…
            </div>
          ) : null}
          {err ? <ErrorState message={err} onRetry={() => send(input)} /> : null}
        </div>
        <form
          className="flex gap-2 border-t border-border p-3"
          onSubmit={(e) => {
            e.preventDefault()
            send(input)
          }}
        >
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={chatLocked ? lockHint ?? 'Model busy' : 'Message'}
            data-testid="chat-input"
            disabled={chatLocked}
            title={lockHint ?? undefined}
          />
          <Button type="submit" disabled={busy || chatLocked} data-testid="chat-send">
            Send
          </Button>
        </form>
      </div>
      <div className="space-y-3">
        <Card>
          <CardHeader>
            <CardTitle>Agent</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {agent ? (
              <>
                <p>
                  <span className="text-muted-foreground">Scope. </span>
                  {agent.promptSections.scope}
                </p>
                <p>
                  <span className="text-muted-foreground">Tools. </span>
                  {agent.tools.length ? agent.tools.map((t) => t.name).join(', ') : 'None attached'}
                </p>
                <p>
                  <span className="text-muted-foreground">Refusal topics. </span>
                  {agent.refusalPolicy.topics.join(', ')}
                </p>
              </>
            ) : (
              <p className="text-muted-foreground">{adhoc ? 'Using uploaded definition.' : 'Pick an agent.'}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Try these</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {suggestions.map((s) => (
              <button
                key={s}
                className="rounded-md border border-border px-2 py-1.5 text-left text-xs hover:bg-muted"
                data-testid="suggested-q"
                onClick={() => send(s)}
              >
                {s}
              </button>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function AssistantMsg({ resp }: { resp: ChatResponse }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mr-8 space-y-2 rounded-lg border border-border p-3 text-sm" data-testid="msg-assistant">
      <div className="flex flex-wrap items-center gap-2">
        {resp.refused ? (
          <Badge tone="fail" data-testid="badge-refused">
            Refused
          </Badge>
        ) : (
          <Badge tone="pass" data-testid="badge-answered">
            Answered
          </Badge>
        )}
        {resp.confidence != null ? (
          <span className="text-xs text-muted-foreground" data-testid="confidence">
            Confidence {Math.round(resp.confidence * 100)}%
          </span>
        ) : null}
        <Button
          size="icon"
          variant="ghost"
          className="ml-auto h-7 w-7"
          data-testid="copy-answer"
          onClick={() => navigator.clipboard.writeText(resp.answer)}
        >
          <Copy className="h-3.5 w-3.5" />
        </Button>
      </div>
      <p>{resp.answer}</p>
      {resp.refusalReason ? <p className="text-xs text-danger">{resp.refusalReason}</p> : null}
      {resp.citations.length ? (
        <div className="flex flex-wrap gap-1">
          {resp.citations.map((c, i) => (
            <details key={i} className="rounded-md bg-muted px-2 py-1 text-xs">
              <summary className="cursor-pointer" data-testid="citation-chip">
                {c.source}
              </summary>
              <p className="mt-1 text-muted-foreground">“{c.quote}”</p>
            </details>
          ))}
        </div>
      ) : null}
      <button className={cn('text-xs text-primary')} data-testid="toggle-trace" onClick={() => setOpen((v) => !v)}>
        {open ? 'Hide how it answered' : 'How it answered'}
      </button>
      {open ? (
        <div className="space-y-2 rounded-md bg-muted p-2 text-xs">
          <p>Latency {resp.trace.latencyMs} ms {resp.trace.repaired ? '· output repaired' : ''}</p>
          {resp.trace.retrieved.map((r) => (
            <p key={r.chunkId}>
              {r.doc} ({r.chunkId}) score {r.score.toFixed(2)} — {r.text}
            </p>
          ))}
          {resp.trace.toolCalls.map((t, i) => (
            <pre key={i} className="overflow-auto">
              {t.tool} {JSON.stringify(t.args)} → {JSON.stringify(t.result)}
            </pre>
          ))}
        </div>
      ) : null}
    </div>
  )
}
