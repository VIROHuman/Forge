import type { Chunk } from '../types.js'
import type { RunBudget } from '../llm/budget.js'
import { bm25Scores } from './bm25.js'
import { ensureEmbeddings, vectorScores } from './vector.js'
import { Cancelled, Paused } from '../events.js'
import { maybeRun } from '../db/store.js'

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

export interface HybridOpts {
  topK: number
  alpha: number
  minScore: number
  mode: 'hybrid' | 'vector' | 'bm25'
  candidatePool?: number
  runId?: string
  budget?: RunBudget
}

function takeBm25(bm: { chunk: Chunk; score: number }[], opts: HybridOpts): Hit[] {
  return [...bm]
    .sort((a, b) => b.score - a.score)
    .filter((h) => h.score >= opts.minScore)
    .slice(0, opts.topK)
}

export async function hybridSearch(query: string, chunks: Chunk[], opts: HybridOpts): Promise<Hit[]> {
  if (!chunks.length) return []
  const bm = bm25Scores(query, chunks)
  if (opts.mode === 'bm25') return takeBm25(bm, opts)

  const pool = Math.min(chunks.length, opts.candidatePool ?? Math.max(opts.topK * 4, 24))
  const rankedBm = [...bm].sort((a, b) => b.score - a.score)
  const candidates = rankedBm.slice(0, pool).map((x) => x.chunk)

  try {
    await ensureEmbeddings(candidates, { runId: opts.runId, budget: opts.budget })
  } catch (e) {
    if (e instanceof Paused || e instanceof Cancelled) throw e
    const rec = opts.runId ? maybeRun(opts.runId) : undefined
    if (rec) rec.embedFallback = 'bm25'
    return takeBm25(bm, opts)
  }

  if (candidates.every((c) => !c.embedding.length)) return takeBm25(bm, opts)

  const vec = await vectorScores(query, candidates, { runId: opts.runId, budget: opts.budget })
  const bmById = new Map(bm.map((x) => [x.chunk.id, x.score]))
  const vecById = new Map(vec.map((x) => [x.chunk.id, x.score]))
  const bN = minMax(candidates.map((c) => bmById.get(c.id) ?? 0))
  const vN = minMax(candidates.map((c) => vecById.get(c.id) ?? 0))
  const alpha = opts.mode === 'vector' ? 1 : opts.alpha
  const fused = candidates.map((c, i) => ({
    chunk: c,
    score: alpha * (vN[i] ?? 0) + (1 - alpha) * (bN[i] ?? 0),
  }))
  fused.sort((a, b) => b.score - a.score)
  return fused.filter((h) => h.score >= opts.minScore).slice(0, opts.topK)
}
