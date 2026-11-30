import { z } from 'zod'
import { generateJson } from '../llm/generateJson.js'
import type { RunBudget } from '../llm/budget.js'

export async function rewriteQuery(query: string, budget?: RunBudget, runId?: string) {
  try {
    const { data } = await generateJson('query_rewrite', { query }, z.object({ query: z.string() }), {
      runId,
      stage: 'generation',
      budget,
      temperature: 0,
    })
    return data.query || query
  } catch {
    return query
  }
}
