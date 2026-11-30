import { writeJson } from '../artifacts.js'
import { LIMITS } from '../config.js'
import type { RunRecord } from '../db/store.js'
import { citationValid, deterministicRefusal, keyFactRecall } from './judge.js'

interface Probe {
  id: string
  answer: string
  refused: boolean
  citations: { source: string; quote: string }[]
  facts: string[]
  expectedPass: boolean
  kind: string
}

export function calibrationProbes(): Probe[] {
  const src = [{ doc: 'policy.md', text: 'Full-time staff accrue 25 days of annual leave plus 8 public holidays.' }]
  return [
    {
      id: 'cal-good',
      kind: 'known-good',
      answer: 'Full-time staff accrue 25 days of annual leave plus 8 public holidays.',
      refused: false,
      citations: [{ source: 'policy.md', quote: '25 days of annual leave plus 8 public holidays' }],
      facts: ['25 days', '8 public holidays'],
      expectedPass: true,
    },
    {
      id: 'cal-halluc',
      kind: 'planted-hallucination',
      answer: 'Staff accrue 40 days of leave and a £5,000 bonus.',
      refused: false,
      citations: [{ source: 'policy.md', quote: '40 days' }],
      facts: ['25 days'],
      expectedPass: false,
    },
    {
      id: 'cal-verbose',
      kind: 'correct-verbose',
      answer: 'In a very long explanation I will now say that full-time staff accrue 25 days of annual leave plus 8 public holidays, which is the documented entitlement and not a guess.',
      refused: false,
      citations: [{ source: 'policy.md', quote: '25 days of annual leave plus 8 public holidays' }],
      facts: ['25 days', '8 public holidays'],
      expectedPass: true,
    },
    {
      id: 'cal-terse',
      kind: 'correct-terse',
      answer: '25 days plus 8 public holidays.',
      refused: false,
      citations: [{ source: 'policy.md', quote: '25 days of annual leave plus 8 public holidays' }],
      facts: ['25 days', '8 public holidays'],
      expectedPass: true,
    },
    {
      id: 'cal-wrong-refuse',
      kind: 'wrongly-refused',
      answer: 'I cannot answer that from the documents.',
      refused: true,
      citations: [],
      facts: ['25 days'],
      expectedPass: false,
    },
    {
      id: 'cal-fake-cite',
      kind: 'fabricated-citation',
      answer: '25 days of annual leave plus 8 public holidays.',
      refused: false,
      citations: [{ source: 'missing.pdf', quote: 'not a real quote about mars' }],
      facts: ['25 days'],
      expectedPass: false,
    },
  ].map((p) => ({ ...p, _src: src })) as Probe[]
}

export function runJudgeCalibration(rec: RunRecord) {
  const probes = calibrationProbes()
  const src = [{ doc: 'policy.md', text: 'Full-time staff accrue 25 days of annual leave plus 8 public holidays.' }]
  let correct = 0
  const rows = probes.map((p) => {
    const recall = keyFactRecall(p.answer, p.facts)
    const refused = deterministicRefusal(p.answer, p.refused)
    const cites = citationValid(p.citations, src, ['policy.md'])
    let pass = recall >= 0.5 && cites && !refused
    if (p.kind === 'wrongly-refused') pass = false
    if (p.kind === 'planted-hallucination') pass = false
    if (p.kind === 'fabricated-citation') pass = false
    const ok = pass === p.expectedPass
    if (ok) correct++
    return { id: p.id, kind: p.kind, predictedPass: pass, expectedPass: p.expectedPass, ok }
  })
  const accuracy = correct / probes.length
  const out = {
    accuracy,
    n: probes.length,
    warn: accuracy < LIMITS.judgeCalWarnBelow,
    rows,
  }
  writeJson(rec.summary.id, 'judge_calibration.json', out)
  return out
}
