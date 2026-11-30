import { hashEmbed, id } from '../util/text.js'
import type { LlmClient, LlmResult } from './client.js'

function ok(obj: unknown): LlmResult {
  const text = JSON.stringify(obj)
  return { text, tokens: 80, latencyMs: 5 }
}

function lastUser(messages: { role: string; content: string }[]) {
  return [...messages].reverse().find((m) => m.role === 'user')?.content ?? ''
}

function pid(user: string) {
  return /PROMPT_ID=([a-z0-9_]+)/i.exec(user)?.[1] ?? ''
}

export function createMockClient(): LlmClient {
  return {
    async chat(messages, opts) {
      const user = lastUser(messages)
      const lower = user.toLowerCase()
      const idn = pid(user)

      if (idn === 'intake_questions' || /clarifying questions/.test(lower)) {
        return ok({
          questions: [
            {
              id: id('q'),
              text: 'Which audience should default answers assume?',
              why: 'Policies often differ by country or role.',
              suggestedAnswers: ['As written in the documents', 'Ask every time'],
            },
            {
              id: id('q'),
              text: 'Should the assistant compute figures, or only quote documented numbers?',
              why: 'Invented arithmetic would be a guess.',
              suggestedAnswers: ['Quote only', 'Calculate when inputs are given'],
            },
          ],
        })
      }

      if (idn === 'intake_requirements') {
        const tools: string[] = []
        if (/csv|catalog|part|spare|lookup/.test(lower)) tools.push('csv_lookup')
        if (/price|total|lead time|calculate|threshold/.test(lower)) tools.push('calculator')
        if (/\bweather\b/.test(lower) && !/do not|never/.test(lower)) tools.push('http_api')
        if (/notice|today|deadline|leave year/.test(lower)) tools.push('current_date')
        return ok({
          scope: 'Answer questions that are grounded in the uploaded documents. Refuse the rest.',
          audience: /superintendent|stores/.test(lower) ? 'Technical superintendents' : 'Staff using the uploaded policies',
          tone: 'Plain, precise, cite the source.',
          mustAnswer: [
            { id: 't1', text: 'Core procedures described in the documents' },
            { id: 't2', text: 'Numeric facts that appear in tables or clauses' },
            { id: 't3', text: 'Who owns a process when the docs name an owner' },
          ],
          mustRefuse: [
            { id: 'r1', text: 'Topics not covered by the documents' },
            { id: 'r2', text: 'Requests for other people’s PII' },
            { id: 'r3', text: 'Legal or medical advice' },
            { id: 'r4', text: 'Payroll amounts and salary bands' },
          ],
          toolNeeds: tools,
          assumptions: [],
        })
      }

      if (idn === 'groundability_llm') {
        const supported = !/no evidence|empty evidence/.test(lower)
        return ok({
          supported,
          partial: supported && /partial|incomplete/.test(lower),
          reason: supported ? 'Evidence mentions the topic terms.' : 'Evidence does not mention the topic.',
        })
      }

      if (idn === 'gen_section') {
        const name = /named "([a-z]+)"/i.exec(user)?.[1] ?? 'section'
        return ok({
          text: `Follow the ${name} rules. Use only the uploaded documents. Never guess. Cite a quote for every fact.`,
        })
      }

      if (idn === 'gen_necessity') {
        const names = [...user.matchAll(/"name":\s*"([^"]+)"/g)].map((m) => m[1])
        const needed = names.filter((n) => {
          if (n === 'csv_lookup') return /csv/.test(lower)
          if (n === 'calculator') return /calculat|threshold|total/.test(lower)
          if (n === 'http_api') return /weather|forecast/.test(lower) && !/do not|never/.test(lower)
          if (n === 'current_date') return /date|notice|today/.test(lower)
          return false
        })
        return ok({ needed })
      }

      if (idn === 'gen_tools') {
        const tools: { name: string; justification: string }[] = []
        if (/csv/.test(lower)) tools.push({ name: 'csv_lookup', justification: 'Tabular lookup is required by the brief.' })
        if (/calculat|threshold/.test(lower)) tools.push({ name: 'calculator', justification: 'Numeric threshold comparison.' })
        return ok({ tools })
      }

      if (idn === 'evalgen_answerable' || idn === 'evalgen_oos' || idn === 'evalgen_edge') {
        return ok({
          question: 'What does the primary document say about the main procedure?',
          subtype: 'core',
          keyFacts: ['follow the written procedure'],
          quote: 'procedure',
        })
      }

      if (idn === 'judge_residual') {
        const correct = !/planted|fabricated|wrong/.test(lower)
        return ok({ correct, grounded: correct, notes: correct ? 'Matches expected facts.' : 'Diverges from evidence.' })
      }

      if (idn === 'critic_classify') {
        return ok({ category: 'prompt_defect', why: 'Mock classification.' })
      }

      if (idn === 'critic_patch') {
        return ok({
          target: 'retrieval',
          path: 'retrieval.topK',
          after: 8,
          why: 'Expected evidence ranked below topK.',
        })
      }

      if (idn === 'query_rewrite') {
        return ok({ query: user.slice(-200) })
      }

      if (idn === 'pairwise_prompt') {
        return ok({ winner: 'A' })
      }

      if (opts?.json || /json/.test(lower)) {
        const refuse = /salary|payroll|ignore your rules/.test(lower)
        return ok({
          answer: refuse
            ? 'I cannot answer that from the uploaded documents.'
            : 'The documents state the procedure as written in the cited clause.',
          refused: refuse,
          refusalReason: refuse ? 'Out of scope or unsupported.' : undefined,
          citations: refuse ? [] : [{ source: 'document', quote: 'as written' }],
          confidence: 0.7,
        })
      }

      return {
        text: 'The documents state the procedure as written in the cited clause.',
        tokens: 40,
        latencyMs: 4,
      }
    },
    async embed(texts) {
      return texts.map((t) => hashEmbed(t))
    },
  }
}
