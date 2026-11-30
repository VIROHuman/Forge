import fs from 'node:fs/promises'
import path from 'node:path'
import { parse } from 'csv-parse/sync'
import mammoth from 'mammoth'

export type DocType = 'pdf' | 'csv' | 'txt' | 'md' | 'docx'

export function detectType(filename: string): DocType {
  const ext = path.extname(filename).toLowerCase()
  if (ext === '.pdf') return 'pdf'
  if (ext === '.csv') return 'csv'
  if (ext === '.md') return 'md'
  if (ext === '.docx') return 'docx'
  return 'txt'
}

export interface ParsedDoc {
  filename: string
  type: DocType
  text: string
  pages?: number
  columns?: string[]
  rowCount?: number
  sampleRows?: Record<string, string>[]
}

export async function parseFile(filePath: string, originalName?: string): Promise<ParsedDoc> {
  const filename = originalName ?? path.basename(filePath)
  const type = detectType(filename)
  const buf = await fs.readFile(filePath)
  if (type === 'csv') return parseCsv(filename, buf.toString('utf8'))
  if (type === 'docx') {
    const r = await mammoth.extractRawText({ buffer: buf })
    return { filename, type, text: r.value }
  }
  if (type === 'pdf') {
    try {
      const { default: pdfParse } = await import('pdf-parse')
      const r = await pdfParse(buf)
      return { filename, type, text: r.text || buf.toString('utf8'), pages: r.numpages }
    } catch {
      return { filename, type, text: buf.toString('utf8') }
    }
  }
  return { filename, type, text: buf.toString('utf8') }
}

function parseCsv(filename: string, text: string): ParsedDoc {
  const records = parse(text, { columns: true, skip_empty_lines: true, relax_column_count: true }) as Record<string, string>[]
  const columns = records[0] ? Object.keys(records[0]) : []
  const asText = [
    `CSV columns: ${columns.join(', ')}. Rows: ${records.length}.`,
    ...records.map((row, i) => `Row ${i + 1}: ${columns.map((c) => `${c}=${row[c]}`).join('; ')}`),
  ].join('\n')
  return {
    filename,
    type: 'csv',
    text: asText,
    columns,
    rowCount: records.length,
    sampleRows: records.slice(0, 5),
  }
}
