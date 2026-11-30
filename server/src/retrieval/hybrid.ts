import type { Chunk } from '../types.js'
import { bm25Scores } from './bm25.js'
import { vectorScores } from './vector.js'

function minMax(xs: number[]) {
  const lo = Math.min(...xs)
  const hi = Math.max(...xs)
  if (hi === lo) return xs.map(() => 0)
  return xs.map((x) => (x - lo) / (hi - lo))
}

export interface Hit {
  chunk: Chunk
  score: number
}

export async function hybridSearch(
  query: string,
  chunks: Chunk[],
  opts: { topK: number; alpha: number; minScore: number; mode: 'hybrid' | 'vector' | 'bm25' },
): Promise<Hit[]> {
  if (!chunks.length) return []
  const bm = bm25Scores(query, chunks)
  const vec = opts.mode === 'bm25' ? bm.map((x) => ({ ...x, score: 0 })) : await vectorScores(query, chunks)
  const bN = minMax(bm.map((x) => x.score))
  const vN = minMax(vec.map((x) => x.score))
  const alpha = opts.mode === 'vector' ? 1 : opts.mode === 'bm25' ? 0 : opts.alpha
  const fused = chunks.map((c, i) => ({
    chunk: c,
    score: alpha * (vN[i] ?? 0) + (1 - alpha) * (bN[i] ?? 0),
  }))
  fused.sort((a, b) => b.score - a.score)
  return fused.filter((h) => h.score >= opts.minScore).slice(0, opts.topK)
}
