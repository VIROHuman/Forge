import { cosine } from '../util/text.js'
import { embedTexts } from '../llm/embeddings.js'
import type { Chunk } from '../types.js'
import type { RunBudget } from '../llm/budget.js'
import { persistChunks } from '../db/store.js'
import { Cancelled, Paused } from '../events.js'

export async function ensureEmbeddings(
  chunks: Chunk[],
  opts?: { runId?: string; budget?: RunBudget },
) {
  const missing = chunks.filter((c) => !c.embedding.length)
  if (!missing.length) return
  const vecs = await embedTexts(
    missing.map((c) => c.text),
    opts?.budget,
    opts?.runId,
  )
  missing.forEach((c, i) => {
    c.embedding = vecs[i] ?? []
  })
  if (opts?.runId) await persistChunks(opts.runId, missing)
}

export async function vectorScores(
  query: string,
  chunks: Chunk[],
  opts?: { runId?: string; budget?: RunBudget },
) {
  if (!chunks.length || chunks.every((c) => !c.embedding.length)) {
    return chunks.map((c) => ({ chunk: c, score: 0 }))
  }
  let qv: number[]
  try {
    qv = (await embedTexts([query], opts?.budget, opts?.runId))[0]
  } catch (e) {
    if (e instanceof Paused || e instanceof Cancelled) throw e
    return chunks.map((c) => ({ chunk: c, score: 0 }))
  }
  if (!qv?.length) return chunks.map((c) => ({ chunk: c, score: 0 }))
  return chunks.map((c) => ({
    chunk: c,
    score: c.embedding.length ? cosine(qv, c.embedding) : 0,
  }))
}
