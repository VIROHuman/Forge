import { cosine } from '../util/text.js'
import { embedTexts } from '../llm/embeddings.js'
import type { Chunk } from '../types.js'

export async function vectorScores(query: string, chunks: Chunk[]) {
  const qv = (await embedTexts([query]))[0]
  if (!qv?.length) throw new Error('Embedding failed for the retrieval query')
  return chunks.map((c) => {
    if (!c.embedding.length) throw new Error(`Chunk ${c.id} has no embedding`)
    return { chunk: c, score: cosine(qv, c.embedding) }
  })
}
