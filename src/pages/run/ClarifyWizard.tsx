import { api, type Question } from '@/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useState } from 'react'
import { notify } from '@/lib/notify'

export function ClarifyWizard({
  runId,
  questions,
  open,
  onDone,
}: {
  runId: string
  questions: Question[]
  open: boolean
  onDone: () => void
}) {
  const qs = questions.slice(0, 5)
  const [i, setI] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const q = qs[i]
  if (!q) return null

  async function submit(useDefaults = false) {
    setBusy(true)
    try {
      await api().postAnswers(
        runId,
        useDefaults
          ? { useDefaults: true }
          : { answers: qs.map((x) => ({ questionId: x.id, answer: answers[x.id] || '' })) },
      )
      notify.success(useDefaults ? 'Using defaults. Assumptions will be listed in the report.' : 'Answers sent.')
      onDone()
    } catch (e) {
      notify.error(e, 'Could not send answers')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent className="max-w-lg" onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogTitle>Clarifying questions</DialogTitle>
        <DialogDescription>
          Question {i + 1} of {qs.length}. Generation has not started.
        </DialogDescription>
        <p className="mt-3 text-sm font-medium">{q.text}</p>
        <p className="mt-1 text-xs text-muted-foreground">Why we ask: {q.why}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {(q.suggestedAnswers ?? []).map((s) => (
            <button
              key={s}
              type="button"
              data-testid="suggested-answer"
              className="rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"
              onClick={() => setAnswers({ ...answers, [q.id]: s })}
            >
              {s}
            </button>
          ))}
        </div>
        <Textarea
          className="mt-3 min-h-[80px]"
          data-testid="clarify-input"
          value={answers[q.id] ?? ''}
          onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="outline" disabled={i === 0} onClick={() => setI((n) => n - 1)} data-testid="clarify-back">
            Back
          </Button>
          {i < qs.length - 1 ? (
            <Button onClick={() => setI((n) => n + 1)} data-testid="clarify-next">
              Next
            </Button>
          ) : (
            <Button disabled={busy} onClick={() => submit(false)} data-testid="clarify-submit">
              Send answers
            </Button>
          )}
          <Button variant="ghost" disabled={busy} onClick={() => submit(true)} data-testid="clarify-skip">
            Skip and use defaults
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Skipping records factory defaults as assumptions in the quality report.
        </p>
      </DialogContent>
    </Dialog>
  )
}
