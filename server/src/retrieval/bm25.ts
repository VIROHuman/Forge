import { tokens } from '../util/text.js'
import type { Chunk } from '../types.js'

export function bm25Scores(query: string, chunks: Chunk[], k1 = 1.2, b = 0.75) {
  const q = tokens(query)
  const docs = chunks.map((c) => tokens(c.text))
  const avg = docs.reduce((s, d) => s + d.length, 0) / Math.max(docs.length, 1)
  const df = new Map<string, number>()
  for (const d of docs) {
    const seen = new Set(d)
    for (const t of seen) df.set(t, (df.get(t) ?? 0) + 1)
  }
  const N = docs.length || 1
  return chunks.map((c, i) => {
    const d = docs[i]
    const tfmap = new Map<string, number>()
    for (const t of d) tfmap.set(t, (tfmap.get(t) ?? 0) + 1)
    let score = 0
    for (const t of q) {
      const tf = tfmap.get(t) ?? 0
      if (!tf) continue
      const n = df.get(t) ?? 0
      const idf = Math.log((N - n + 0.5) / (n + 0.5) + 1)
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (d.length / avg))))
    }
    return { chunk: c, score }
  })
}
