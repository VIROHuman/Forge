import { cosine } from '../util/text.js'
import { embedTexts } from '../llm/embeddings.js'
import type { Chunk } from '../types.js'

export async function vectorScores(query: string, chunks: Chunk[]) {
  if (!chunks.length || chunks.every((c) => !c.embedding.length)) {
    return chunks.map((c) => ({ chunk: c, score: 0 }))
  }
  let qv: number[]
  try {
    qv = (await embedTexts([query]))[0]
  } catch {
    return chunks.map((c) => ({ chunk: c, score: 0 }))
  }
  if (!qv?.length) return chunks.map((c) => ({ chunk: c, score: 0 }))
  return chunks.map((c) => ({
    chunk: c,
    score: c.embedding.length ? cosine(qv, c.embedding) : 0,
  }))
}
