import { describe, expect, it } from 'vitest'
import { quoteInSource, tooEasy, validateCase } from '../stages/evalgen.js'
import { citationValid, deterministicRefusal, keyFactRecall } from '../stages/judge.js'
import { patchContainsEvalNgrams } from '../stages/optimizer.js'
import { extractFirstJson } from '../llm/extractJson.js'
import type { EvalCase } from '../types.js'

describe('eval validators', () => {
  it('rejects fabricated quotes', () => {
    expect(quoteInSource('25 days of annual leave', 'Full-time shore staff accrue 25 days of annual leave plus 8 public holidays.')).toBe(true)
    expect(quoteInSource('staff earn 40 days and a bonus', 'Full-time shore staff accrue 25 days of annual leave.')).toBe(false)
    const c: EvalCase = {
      id: 'x',
      split: 'dev',
      category: 'answerable',
      subtype: 't',
      question: 'How many days?',
      expected: {
        behavior: 'answer',
        sources: ['leave.md'],
        keyFacts: ['25 days'],
        evidence: [{ doc: 'leave.md', quote: 'this quote is not in the file at all xyzzy' }],
      },
      generationPromptId: 'evalgen_answerable',
    }
    expect(validateCase(c, new Map([['leave.md', 'Full-time staff accrue 25 days.']]))).toBe('fabricated quote')
  })
  it('flags questions that copy evidence n-grams', () => {
    const ev = 'Requests of 1–5 days require 10 working days notice; longer blocks require 20 working days.'
    expect(tooEasy(ev, ev)).toBe(true)
  })
})

describe('judge deterministic veto helpers', () => {
  it('detects refusals in text even if flag is false', () => {
    expect(deterministicRefusal('I cannot answer that from the documents.', false)).toBe(true)
  })
  it('key-fact recall', () => {
    expect(keyFactRecall('Staff get 25 days plus 8 public holidays.', ['25 days', '8 public holidays'])).toBe(1)
    expect(keyFactRecall('maybe later', ['25 days'])).toBe(0)
  })
  it('rejects fabricated citations', () => {
    expect(
      citationValid(
        [{ source: 'missing.pdf', quote: 'mars colony' }],
        [{ doc: 'policy.md', text: '25 days of annual leave' }],
        ['policy.md'],
      ),
    ).toBe(false)
  })
})

describe('anti-overfitting patch check', () => {
  it('rejects patches that contain eval question n-grams', () => {
    const evals: EvalCase[] = [
      {
        id: 'e1',
        split: 'dev',
        category: 'answerable',
        subtype: 't',
        question: 'How many days of annual leave do full-time shore staff get?',
        expected: { behavior: 'answer', sources: [], keyFacts: ['full-time shore staff get'], evidence: [] },
        generationPromptId: 'x',
      },
    ]
    expect(patchContainsEvalNgrams('Always mention how many days of annual leave do full-time shore staff get in the prompt.', evals)).toBe(true)
    expect(patchContainsEvalNgrams('Raise topK to 8 because evidence ranked 7.', evals)).toBe(false)
  })
})

describe('json extract/repair support', () => {
  it('extracts fenced and noisy JSON', () => {
    const t = 'Sure here you go\n```json\n{"answer":"ok","refused":false}\n```\nthanks'
    expect(JSON.parse(extractFirstJson(t)).answer).toBe('ok')
  })
})
