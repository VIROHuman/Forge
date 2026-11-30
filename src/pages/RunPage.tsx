import { api, STAGE_LABEL, type Stage } from '@/api'
import { ChatPanel } from '@/components/chat/ChatPanel'
import { StatusBadge } from '@/components/status/StatusBadge'
import { ErrorState } from '@/components/status/EmptyState'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useRunEvents } from '@/hooks/useRunEvents'
import { formatElapsedSeconds } from '@/lib/utils'
import { AgentTab } from '@/pages/run/AgentTab'
import { ActivityLog } from '@/pages/run/ActivityLog'
import { ClarifyWizard } from '@/pages/run/ClarifyWizard'
import { EvalTab } from '@/pages/run/EvalTab'
import { GroundabilityTab } from '@/pages/run/GroundabilityTab'
import { IterationsTab } from '@/pages/run/IterationsTab'
import { OverviewTab } from '@/pages/run/OverviewTab'
import { ReportTab } from '@/pages/run/ReportTab'
import { RequirementsTab } from '@/pages/run/RequirementsTab'
import { StageStepper } from '@/pages/run/StageStepper'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { notify } from '@/lib/notify'

function summaryLive(s?: string) {
  return s === 'running' || s === 'queued'
}

const TAB_FOR_STAGE: Record<Stage, string> = {
  intake: 'overview',
  clarify: 'overview',
  requirements: 'requirements',
  groundability: 'groundability',
  generation: 'agent',
  evalgen: 'evals',
  baseline: 'iterations',
  iteration: 'iterations',
  report: 'report',
}

export function RunPage() {
  const { id = '' } = useParams()
  const qc = useQueryClient()
  const run = useQuery({
    queryKey: ['run', id],
    queryFn: () => api().getRun(id),
    meta: { silent: true },
    refetchInterval: (q) => {
      const s = q.state.data?.summary.status
      return s === 'running' || s === 'queued' ? 1500 : s === 'paused' ? 4000 : 8000
    },
  })
  const questions = useQuery({
    queryKey: ['questions', id],
    queryFn: () => api().getQuestions(id),
    enabled: run.data?.summary.status === 'awaiting_answers',
    meta: { silent: true },
  })
  const agents = useQuery({ queryKey: ['agents'], queryFn: () => api().listAgents() })
  const { events, paused, setPaused, connected } = useRunEvents(id)
  const progress = useQuery({
    queryKey: ['progress', id],
    queryFn: () => api().getProgress(id),
    meta: { silent: true },
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 1000 : 4000),
  })
  const [tab, setTab] = useState('overview')
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [confirmKill, setConfirmKill] = useState(false)
  const p = progress.data
  const lastStatus = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (p?.overallPct != null && (summaryLive(run.data?.summary.status))) {
      document.title = `(${Math.round(p.overallPct)}%) ForgeAI`
    } else document.title = 'ForgeAI'
    return () => {
      document.title = 'ForgeAI'
    }
  }, [p?.overallPct, run.data?.summary.status])

  useEffect(() => {
    const s = run.data?.summary.status
    if (!s || lastStatus.current === s) return
    const prev = lastStatus.current
    lastStatus.current = s
    const attention =
      s === 'completed' || s === 'failed' || s === 'awaiting_answers' || s === 'awaiting_approval' || s === 'blocked'
    if (!attention) return
    if (!prev && (s === 'failed' || s === 'completed' || s === 'cancelled')) return
    const storageKey = `forgeai.toast.run.${id}`
    try {
      if (sessionStorage.getItem(storageKey) === s) return
      sessionStorage.setItem(storageKey, s)
    } catch {
      /* private mode */
    }
    const msg =
      s === 'awaiting_answers'
        ? 'Run needs answers'
        : s === 'awaiting_approval'
          ? 'Run needs approval'
          : s === 'blocked'
            ? 'Groundability guard blocked the run'
            : s === 'failed'
              ? 'Run failed'
              : 'Run completed'
    const toastId = `run-${id}-status`
    if (s === 'failed' || s === 'blocked') notify.error(msg, msg, toastId)
    else notify.info(msg, toastId)
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification('ForgeAI', { body: msg, tag: toastId })
    }
  }, [id, run.data?.summary.status])

  if (run.isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10" />
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    )
  }
  if (run.isError || !run.data) {
    return <ErrorState message="Could not load this run." onRetry={() => run.refetch()} />
  }

  const { summary, docs } = run.data
  const live = summary.status === 'running' || summary.status === 'queued'
  const canPause = summary.status === 'running'
  const canResume = summary.status === 'paused'
  const canKill = live || summary.status === 'paused' || summary.status === 'awaiting_answers' || summary.status === 'awaiting_approval'
  const tokensUsed = events.reduce((n, e) => n + (typeof e.data?.tokens === 'number' ? e.data.tokens : 0), 0)
  const tokenLimit = 120000
  const tokenPct = Math.min(100, (tokensUsed || (summary.finalScore ? 70 : 15)) )

  function scrollTo(stage: Stage) {
    setTab(TAB_FOR_STAGE[stage])
    document.getElementById(`panel-${TAB_FOR_STAGE[stage]}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function cancel() {
    try {
      await api().cancelRun(id)
      notify.info('Run stopped. Partial results kept.')
      setConfirmCancel(false)
      qc.invalidateQueries({ queryKey: ['run', id] })
    } catch (e) {
      notify.error(e, 'Could not cancel')
    }
  }

  async function pause() {
    try {
      await api().pauseRun(id)
      notify.info('Pause requested. Work stops after the current model call.')
      qc.invalidateQueries({ queryKey: ['run', id] })
    } catch (e) {
      notify.error(e, 'Could not pause')
    }
  }

  async function resumePaused() {
    try {
      await api().resume(id, 'continue')
      notify.info('Resuming from checkpoint.')
      qc.invalidateQueries({ queryKey: ['run', id] })
    } catch (e) {
      notify.error(e, 'Could not resume')
    }
  }

  async function kill() {
    try {
      await api().killRun(id)
      notify.warning('Agent killed. All processing stopped.')
      setConfirmKill(false)
      qc.invalidateQueries({ queryKey: ['run', id] })
    } catch (e) {
      notify.error(e, 'Could not kill the run')
    }
  }

  async function downloadZip() {
    try {
      const blob = await api().downloadArtifacts(id)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${id}-artifacts.zip`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      notify.error(e, 'Download failed')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold">{summary.name}</h1>
            <StatusBadge status={summary.status} />
            {summary.isDemo ? (
              <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] uppercase" data-testid="badge-demo">
                Demo
              </span>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            {STAGE_LABEL[summary.currentStage]} · elapsed{' '}
            {formatElapsedSeconds(p?.elapsedSeconds ?? 0)}
            {p?.etaSeconds != null ? ` · ETA ${Math.round(p.etaSeconds / 60)} min` : ''}
            {p?.queuePosition ? ` · queue #${p.queuePosition}` : ''}
          </p>
          {p?.currentActivity ? <p className="text-xs text-muted-foreground">{p.currentActivity}</p> : null}
          {!connected && live ? (
            <p className="text-xs text-warning" data-testid="reconnecting">
              Reconnecting… Runs continue in the background.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPause ? (
            <Button variant="outline" onClick={pause} data-testid="pause-run">
              Pause
            </Button>
          ) : null}
          {canResume ? (
            <Button variant="outline" onClick={resumePaused} data-testid="resume-run">
              Resume
            </Button>
          ) : null}
          {canKill ? (
            <Button variant="outline" onClick={() => setConfirmKill(true)} data-testid="kill-run">
              Kill agent
            </Button>
          ) : null}
          {live ? (
            <Button variant="outline" onClick={() => setConfirmCancel(true)} data-testid="cancel-run">
              Cancel
            </Button>
          ) : null}
          {summary.status === 'queued' ? (
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  await api().removeFromQueue(id)
                  notify.info('Removed from queue')
                  qc.invalidateQueries({ queryKey: ['run', id] })
                } catch (e) {
                  notify.error(e, 'Could not remove from queue')
                }
              }}
            >
              Remove from queue
            </Button>
          ) : null}
          <Button variant="outline" onClick={downloadZip} data-testid="download-artifacts">
            Download artifacts (.zip)
          </Button>
        </div>
      </div>
      <div className="space-y-1">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Token budget</span>
          <span data-testid="budget-meter">
            {tokensUsed ? `${tokensUsed.toLocaleString()} used` : 'estimated'} / {tokenLimit.toLocaleString()}
          </span>
        </div>
        <Progress value={tokenPct} />
      </div>
      {p ? (
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>
              {p.stageProgress.unit} {p.stageProgress.done}/{p.stageProgress.total}
              {p.liveTally ? ` · pass ${p.liveTally.pass} / fail ${p.liveTally.fail} / uncertain ${p.liveTally.uncertain}` : ''}
            </span>
            <span>{Math.round(p.overallPct)}%</span>
          </div>
          <Progress value={p.overallPct} />
        </div>
      ) : null}
      <Dialog open={confirmKill} onOpenChange={setConfirmKill}>
        <DialogContent>
          <DialogTitle>Kill this agent run?</DialogTitle>
          <p className="mt-2 text-sm text-muted-foreground">
            All model calls, queue work, and remaining stages stop immediately. This cannot be resumed.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmKill(false)}>
              Keep running
            </Button>
            <Button onClick={kill}>Kill agent</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <DialogContent>
          <DialogTitle>Cancel this run?</DialogTitle>
          <p className="mt-2 text-sm text-muted-foreground">Partial results will be kept and a partial report will still be written.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmCancel(false)}>
              Keep running
            </Button>
            <Button onClick={cancel}>Cancel run</Button>
          </div>
        </DialogContent>
      </Dialog>

      <StageStepper current={summary.currentStage} status={summary.status} onSelect={scrollTo} />
      <ActivityLog events={events} paused={paused} onTogglePause={() => setPaused((p) => !p)} connected={connected} />

      <div id="panel-tabs">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList data-testid="run-tabs">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="requirements">Requirements</TabsTrigger>
            <TabsTrigger value="groundability">Groundability</TabsTrigger>
            <TabsTrigger value="agent">Agent</TabsTrigger>
            <TabsTrigger value="evals">Eval set</TabsTrigger>
            <TabsTrigger value="iterations">Iterations</TabsTrigger>
            <TabsTrigger value="report">Report</TabsTrigger>
            <TabsTrigger value="chat">Chat</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" id="panel-overview">
            <OverviewTab summary={summary} docs={docs} />
          </TabsContent>
          <TabsContent value="requirements" id="panel-requirements">
            <RequirementsTab runId={id} awaiting={summary.status === 'awaiting_approval'} />
          </TabsContent>
          <TabsContent value="groundability" id="panel-groundability">
            <GroundabilityTab runId={id} blocked={summary.status === 'blocked'} />
          </TabsContent>
          <TabsContent value="agent" id="panel-agent">
            <AgentTab runId={id} />
          </TabsContent>
          <TabsContent value="evals" id="panel-evals">
            <EvalTab runId={id} />
          </TabsContent>
          <TabsContent value="iterations" id="panel-iterations">
            <IterationsTab runId={id} />
          </TabsContent>
          <TabsContent value="report" id="panel-report">
            <ReportTab runId={id} />
          </TabsContent>
          <TabsContent value="chat" id="panel-chat">
            <ChatPanel
              agents={(agents.data ?? []).filter((a) => a.id === summary.agentId || !summary.agentId)}
              initialAgentId={summary.agentId}
            />
          </TabsContent>
        </Tabs>
      </div>

      <ClarifyWizard
        runId={id}
        questions={questions.data ?? []}
        open={summary.status === 'awaiting_answers' && (questions.data?.length ?? 0) > 0}
        onDone={() => {
          qc.invalidateQueries({ queryKey: ['run', id] })
        }}
      />
    </div>
  )
}
