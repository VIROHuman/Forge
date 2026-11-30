import { tokens } from '../util/text.js'
import type { DocProfile } from '../types.js'
import { id } from '../util/text.js'
import type { ParsedDoc } from './parsers.js'

export function profileDoc(parsed: ParsedDoc, chunkCount: number): DocProfile {
  const headings = [...parsed.text.matchAll(/^#{1,3}\s+(.+)$/gm)].map((m) => m[1]).slice(0, 12)
  const freq = new Map<string, number>()
  for (const t of tokens(parsed.text)) {
    if (t.length < 4) continue
    freq.set(t, (freq.get(t) ?? 0) + 1)
  }
  const topics = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([w]) => w)
  const sentences = parsed.text
    .split(/(?<=[.?!])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 40)
    .slice(0, 3)
  const summary =
    parsed.type === 'csv'
      ? `${parsed.filename}: CSV with columns ${parsed.columns?.join(', ')} (${parsed.rowCount ?? 0} rows).`
      : sentences.join(' ') || parsed.text.slice(0, 280)
  return {
    id: id('doc'),
    filename: parsed.filename,
    type: parsed.type,
    pages: parsed.pages,
    chunks: chunkCount,
    summary,
    topics,
    headings,
    entities: topics.slice(0, 5),
    columns: parsed.columns,
    rowCount: parsed.rowCount,
    sampleRows: parsed.sampleRows,
    text: parsed.text,
    warnings: parsed.warnings,
    unreadable: parsed.unreadable,
    language: parsed.language,
  }
}
