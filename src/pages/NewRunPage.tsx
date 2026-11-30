import { api, type RunOptions } from '@/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { formatBytes } from '@/lib/utils'
import { FileText, FolderUp, X } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { useNavigate } from 'react-router-dom'
import { notify } from '@/lib/notify'
import { lockTooltip, useSystemStatus } from '@/hooks/useSystemStatus'

const EXAMPLES = [
  {
    id: 'hr',
    label: 'HR policy assistant for shore staff',
    brief:
      'Build an assistant that answers Harbourline Marine shore-staff questions on annual leave, sick leave, overtime/TOIL, and hybrid working from the uploaded HR policies. It must refuse payroll, salary bands, crew contracts, and legal advice. Cite the clause every time.',
  },
  {
    id: 'spares',
    label: 'Ship-spares procurement assistant',
    brief:
      'Build an assistant that looks up spare part numbers, quoted supplier lead times, and tells superintendents when an RFQ or vessel-down path applies. Attach CSV lookup and a calculator. Do not call weather or live vendor APIs. Never approve a purchase.',
  },
  {
    id: 'it',
    label: 'IT helpdesk assistant',
    brief:
      'Draft an IT helpdesk assistant for shore staff covering password resets, VPN client setup, and laptop issues. Confirm the identity system and whether security incident response is in scope before generating.',
  },
]

export function NewRunPage() {
  const nav = useNavigate()
  const [step, setStep] = useState(0)
  const [brief, setBrief] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const sys = useSystemStatus()
  const lockHint = lockTooltip(sys.data)
  const [options, setOptions] = useState<RunOptions>({
    unattended: false,
    humanCheckpoint: true,
    tournament: false,
    budgetTokens: 120000,
    budgetSeconds: 600,
    profile: 'review',
  })

  const onDrop = useCallback((accepted: File[]) => {
    setFiles((prev) => {
      const names = new Set(prev.map((f) => f.name + f.size))
      return [...prev, ...accepted.filter((f) => !names.has(f.name + f.size))]
    })
  }, [])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    multiple: true,
    accept: {
      'application/pdf': ['.pdf'],
      'text/csv': ['.csv'],
      'text/plain': ['.txt'],
      'text/markdown': ['.md'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
    },
  })

  const briefOk = brief.trim().length >= 20
  const docsOk = files.length >= 1
  const valid = briefOk && docsOk

  async function forge() {
    if (!valid) {
      notify.error('Need a brief of at least 20 characters and at least one file.')
      return
    }
    setBusy(true)
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        void Notification.requestPermission()
      }
      const { runId } = await api().createRun(brief.trim(), files, options)
      notify.success(lockHint ? 'Added to queue. Runs continue in the background.' : 'Run queued.')
      nav(`/app/runs/${runId}`)
    } catch (e) {
      notify.error(e, 'Could not start run')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">New run</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Describe the agent in one paragraph, attach the documents it may use, then forge.
        </p>
      </div>

      <ol className="grid grid-cols-3 gap-2" data-testid="new-run-steps">
        {['Brief', 'Documents', 'Options'].map((label, i) => (
          <li key={label}>
            <button
              type="button"
              onClick={() => setStep(i)}
              className={`w-full rounded-xl border px-3 py-2 text-left text-sm ${step === i ? 'border-indigo-400/50 bg-muted' : 'border-border text-muted-foreground'}`}
            >
              {i + 1}. {label}
            </button>
          </li>
        ))}
      </ol>
      <div className="h-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-gradient-to-r from-indigo-400 to-cyan-300 transition-all" style={{ width: `${((step + 1) / 3) * 100}%` }} />
      </div>

      {step === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Brief</CardTitle>
            <CardDescription>What should this agent do, for whom, and what must it refuse?</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => (
                <Button
                  key={ex.id}
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid={`example-${ex.id}`}
                  onClick={() => setBrief(ex.brief)}
                >
                  {ex.label}
                </Button>
              ))}
            </div>
            <Textarea
              data-testid="brief-input"
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder="e.g. Answer shore-staff leave questions from the uploaded policy. Refuse payroll."
            />
            <div className="text-right text-xs text-muted-foreground" data-testid="brief-count">
              {brief.trim().length} characters {brief.trim().length < 20 ? '(minimum 20)' : ''}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {step === 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>Documents</CardTitle>
            <CardDescription>PDF, CSV, TXT, MD, DOCX. Folders are accepted as a set of files.</CardDescription>
          </CardHeader>
          <CardContent>
            <div
              {...getRootProps()}
              data-testid="dropzone"
              className={`flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-10 text-center ${isDragActive ? 'border-primary bg-indigo-50 dark:bg-indigo-950/20' : 'border-border'}`}
            >
              <input {...getInputProps()} />
              <FolderUp className="h-6 w-6 text-muted-foreground" />
              <p className="text-sm">Drop files or a folder, or click to browse</p>
            </div>
            {files.length > 0 ? (
              <ul className="mt-4 space-y-2">
                {files.map((f) => (
                  <li key={f.name + f.size} className="flex items-center gap-3 rounded-md border border-border px-3 py-2 text-sm">
                    <FileText className="h-4 w-4 text-muted-foreground" />
                    <span className="flex-1 truncate">{f.name}</span>
                    <span className="text-xs text-muted-foreground">{formatBytes(f.size)}</span>
                    <Button
                      size="icon"
                      variant="ghost"
                      data-testid={`remove-file-${f.name}`}
                      aria-label={`Remove ${f.name}`}
                      onClick={() => setFiles((prev) => prev.filter((x) => x !== f))}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">No files yet.</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {step === 2 ? (
        <Card>
          <CardHeader>
            <CardTitle>Run options</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <OptionRow
              id="humanCheckpoint"
              label="Human checkpoint"
              help="Pause after requirements so you can edit scope, refusals, and assumptions before generation."
              checked={options.humanCheckpoint}
              onCheckedChange={(v) => setOptions({ ...options, humanCheckpoint: v })}
            />
            <OptionRow
              id="tournament"
              label="Prompt tournament"
              help="Score a few prompt variants on a slice of the eval set and keep the winner."
              checked={options.tournament}
              onCheckedChange={(v) => setOptions({ ...options, tournament: v })}
            />
            <OptionRow
              id="unattended"
              label="Unattended mode"
              help="Skip clarifying questions and use documented defaults. Assumptions are listed in the report."
              checked={options.unattended}
              onCheckedChange={(v) => setOptions({ ...options, unattended: v })}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="budgetTokens">Token budget</Label>
                <Input
                  id="budgetTokens"
                  type="number"
                  min={10000}
                  data-testid="budget-tokens"
                  value={options.budgetTokens}
                  onChange={(e) => setOptions({ ...options, budgetTokens: Number(e.target.value) })}
                />
                <p className="text-xs text-muted-foreground">Hard cap applied by the server. Default 120,000 tokens.</p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="budgetSeconds">Time budget (seconds)</Label>
                <Input
                  id="budgetSeconds"
                  type="number"
                  min={60}
                  data-testid="budget-seconds"
                  value={options.budgetSeconds}
                  onChange={(e) => setOptions({ ...options, budgetSeconds: Number(e.target.value) })}
                />
                <p className="text-xs text-muted-foreground">Wall clock. Default 10 minutes.</p>
              </div>
            </div>
            <div className="rounded-[14px] border border-border/80 bg-muted/30 p-4 text-sm">
              <p className="font-medium">Review & Forge</p>
              <p className="mt-1 text-muted-foreground">{brief.trim().slice(0, 180) || 'No brief yet.'}</p>
              <p className="mt-1 text-xs text-muted-foreground">{files.length} file(s) · checkpoint {options.humanCheckpoint ? 'on' : 'off'}</p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex justify-between">
        <Button variant="outline" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
          Back
        </Button>
        {step < 2 ? (
          <Button
            onClick={() => {
              if (step === 0 && !briefOk) return notify.error('Brief needs at least 20 characters.')
              if (step === 1 && !docsOk) return notify.error('Attach at least one document.')
              setStep((s) => s + 1)
            }}
          >
            Continue
          </Button>
        ) : (
          <Button size="lg" disabled={!valid || busy} onClick={forge} data-testid="forge-agent" title={lockHint ?? undefined}>
            {busy ? 'Starting…' : lockHint ? 'Add to queue' : 'Forge agent'}
          </Button>
        )}
      </div>
    </div>
  )
}

function OptionRow({
  id,
  label,
  help,
  checked,
  onCheckedChange,
}: {
  id: string
  label: string
  help: string
  checked: boolean
  onCheckedChange: (v: boolean) => void
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <Label htmlFor={id}>{label}</Label>
        <p className="mt-1 text-xs text-muted-foreground">{help}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} data-testid={`opt-${id}`} />
    </div>
  )
}
