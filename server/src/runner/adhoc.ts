import fs from 'node:fs'
import path from 'node:path'
import { chunkText } from '../ingest/chunker.js'
import { parseFile } from '../ingest/parsers.js'
import { embedTexts } from '../llm/embeddings.js'
import type { Chunk } from '../types.js'
import { id } from '../util/text.js'

export async function ingestAdhoc(folder: string): Promise<Chunk[]> {
  const files = fs.readdirSync(folder)
  const chunks: Chunk[] = []
  for (const f of files) {
    const parsed = await parseFile(path.join(folder, f), f)
    const parts = chunkText(parsed.text)
    const vecs = await embedTexts(parts)
    parts.forEach((text, i) => {
      chunks.push({
        id: id('chk'),
        runId: 'adhoc',
        docId: f,
        filename: f,
        text,
        index: i,
        embedding: vecs[i] ?? [],
      })
    })
  }
  return chunks
}
