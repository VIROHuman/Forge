import { getLlm } from './generateJson.js'
import type { RunBudget } from './budget.js'

export async function embedTexts(texts: string[], budget?: RunBudget): Promise<number[][]> {
  if (!texts.length) return []
  const out: number[][] = []
  const batch = 16
  for (let i = 0; i < texts.length; i += batch) {
    const slice = texts.slice(i, i + batch)
    const vecs = await getLlm().embed(slice)
    if (vecs[0] && vecs[0].length && vecs[0].length !== 768) {
      throw new Error(`Embedding dimension ${vecs[0].length} does not match schema vector(768)`)
    }
    budget?.add(slice.reduce((n, s) => n + Math.ceil(s.length / 8), 0))
    out.push(...vecs)
  }
  return out
}
