import { getLlm } from './generateJson.js'
import type { RunBudget } from './budget.js'
import { maybeRun } from '../db/store.js'
import { Cancelled, Paused } from '../events.js'

export async function embedTexts(texts: string[], budget?: RunBudget, runId?: string): Promise<number[][]> {
  if (!texts.length) return []
  const out: number[][] = []
  const batch = 16
  for (let i = 0; i < texts.length; i += batch) {
    const rec = runId ? maybeRun(runId) : undefined
    if (rec?.killRequested || rec?.summary.status === 'failed' || rec?.summary.status === 'cancelled' || rec?.abort?.signal.aborted) {
      throw new Cancelled()
    }
    if (rec?.userPaused || rec?.summary.status === 'paused') throw new Paused()
    const slice = texts.slice(i, i + batch)
    const vecs = await getLlm().embed(slice, { signal: rec?.abort?.signal })
    if (vecs[0] && vecs[0].length && vecs[0].length !== 768) {
      throw new Error(`Embedding dimension ${vecs[0].length} does not match schema vector(768)`)
    }
    budget?.add(slice.reduce((n, s) => n + Math.ceil(s.length / 8), 0))
    out.push(...vecs)
  }
  return out
}
