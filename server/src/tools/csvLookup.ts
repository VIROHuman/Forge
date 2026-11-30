import fs from 'node:fs'
import path from 'node:path'
import { parse } from 'csv-parse/sync'
import { normalize } from '../util/text.js'

export function csvLookup(
  docsDir: string,
  args: { file?: string; column?: string; query?: string; limit?: number },
) {
  const files = fs.existsSync(docsDir)
    ? fs.readdirSync(docsDir).filter((f) => f.toLowerCase().endsWith('.csv'))
    : []
  const target = args.file
    ? files.find((f) => f.toLowerCase() === args.file!.toLowerCase()) ?? files[0]
    : files[0]
  if (!target) return { rows: [], error: 'No CSV in this run' }
  const text = fs.readFileSync(path.join(docsDir, target), 'utf8')
  const records = parse(text, { columns: true, skip_empty_lines: true, relax_column_count: true }) as Record<string, string>[]
  const q = normalize(args.query ?? '')
  const col = args.column
  const hits = records.filter((row) => {
    if (col && row[col] != null) return normalize(String(row[col])).includes(q)
    return Object.values(row).some((v) => normalize(String(v)).includes(q))
  })
  return { file: target, rows: hits.slice(0, args.limit ?? 5) }
}
