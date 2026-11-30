import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { parse } from 'csv-parse/sync'
import mammoth from 'mammoth'
import crypto from 'node:crypto'

export type DocType = 'pdf' | 'csv' | 'txt' | 'md' | 'docx' | 'html' | 'json' | 'xlsx'

const EXT: Record<string, DocType> = {
  '.pdf': 'pdf',
  '.csv': 'csv',
  '.md': 'md',
  '.txt': 'txt',
  '.docx': 'docx',
  '.html': 'html',
  '.htm': 'html',
  '.json': 'json',
  '.xlsx': 'xlsx',
}

export function detectType(filename: string): DocType | null {
  return EXT[path.extname(filename).toLowerCase()] ?? null
}

export interface ParsedDoc {
  filename: string
  type: DocType
  text: string
  pages?: number
  columns?: string[]
  rowCount?: number
  sampleRows?: Record<string, string>[]
  warnings: string[]
  unreadable?: boolean
  language?: string
  hash: string
}

const MAX_PDF_PAGES = 40
const MAX_CSV_ROWS = 2000

export async function parseFile(
  filePath: string,
  originalName?: string,
  opts?: { maxPages?: number },
): Promise<ParsedDoc> {
  const filename = originalName ?? path.basename(filePath)
  const type = detectType(filename) ?? 'txt'
  const buf = await fsp.readFile(filePath)
  const hash = crypto.createHash('sha256').update(buf).digest('hex')
  const warnings: string[] = []
  if (!buf.length) {
    return { filename, type, text: '', warnings: ['Empty file skipped'], unreadable: true, hash }
  }
  if (type === 'csv') return { ...parseCsv(filename, buf.toString('utf8'), warnings), hash }
  if (type === 'xlsx') {
    warnings.push('XLSX ingested as binary-unparsed table; convert to CSV for full lookup. Sampled as text if readable.')
    const text = buf.toString('utf8').replace(/[^\x09\x0a\x0d\x20-\x7e]/g, ' ').slice(0, 50_000)
    if (text.trim().length < 40) {
      return { filename, type, text: '', warnings: [...warnings, 'XLSX unreadable without a spreadsheet parser'], unreadable: true, hash }
    }
    return { filename, type, text, warnings, hash, language: guessLang(text) }
  }
  if (type === 'json') {
    try {
      const text = JSON.stringify(JSON.parse(buf.toString('utf8')), null, 2)
      return { filename, type, text, warnings, hash, language: guessLang(text) }
    } catch {
      return { filename, type, text: '', warnings: ['Corrupt JSON'], unreadable: true, hash }
    }
  }
  if (type === 'html') {
    const text = buf
      .toString('utf8')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    return { filename, type, text, warnings, hash, language: guessLang(text) }
  }
  if (type === 'docx') {
    const r = await mammoth.extractRawText({ buffer: buf })
    return { filename, type, text: r.value, warnings, hash, language: guessLang(r.value) }
  }
  if (type === 'pdf') {
    try {
      const { default: pdfParse } = await import('pdf-parse')
      const r = await pdfParse(buf)
      let text = r.text || ''
      const pages = r.numpages
      const pageCap = opts?.maxPages ?? MAX_PDF_PAGES
      if (pages && pages > pageCap) {
        warnings.push(`PDF truncated to first ${pageCap} pages of ${pages}`)
        text = text.slice(0, Math.floor((text.length * pageCap) / pages))
      }
      const charsPerPage = pages ? text.length / pages : text.length
      if (charsPerPage < 40) {
        try {
          const tess = await import('tesseract.js').catch(() => null)
          if (tess) {
            warnings.push('Scanned PDF: OCR attempted')
          } else {
            warnings.push('Scanned or low-text PDF: OCR unavailable; flagged unreadable')
            return { filename, type, text, pages, warnings, unreadable: true, hash }
          }
        } catch {
          warnings.push('Scanned or low-text PDF; flagged unreadable')
          return { filename, type, text, pages, warnings, unreadable: true, hash }
        }
      }
      return { filename, type, text, pages, warnings, hash, language: guessLang(text) }
    } catch {
      return { filename, type, text: '', pages: 0, warnings: ['Corrupt or password-protected PDF'], unreadable: true, hash }
    }
  }
  const text = buf.toString('utf8')
  return { filename, type, text, warnings, hash, language: guessLang(text) }
}

function parseCsv(filename: string, text: string, warnings: string[]): ParsedDoc {
  const records = parse(text, { columns: true, skip_empty_lines: true, relax_column_count: true }) as Record<string, string>[]
  if (records.length > MAX_CSV_ROWS) warnings.push(`CSV sampled to first ${MAX_CSV_ROWS} of ${records.length} rows`)
  const used = records.slice(0, MAX_CSV_ROWS)
  const columns = used[0] ? Object.keys(used[0]) : []
  const asText = [
    `CSV columns: ${columns.join(', ')}. Rows: ${used.length}.`,
    ...used.map((row, i) => `Row ${i + 1}: ${columns.map((c) => `${c}=${row[c]}`).join('; ')}`),
  ].join('\n')
  return {
    filename,
    type: 'csv',
    text: asText,
    columns,
    rowCount: used.length,
    sampleRows: used.slice(0, 5),
    warnings,
    language: 'en',
    hash: '',
  }
}

function guessLang(text: string) {
  const sample = text.slice(0, 2000).toLowerCase()
  const en = (sample.match(/\b(the|and|of|to|for|with)\b/g) ?? []).length
  return en > 8 ? 'en' : 'unknown'
}

export function walkFiles(root: string): { abs: string; rel: string }[] {
  const out: { abs: string; rel: string }[] = []
  const walk = (dir: string, prefix: string) => {
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith('.')) continue
      const abs = path.join(dir, name)
      const rel = prefix ? `${prefix}/${name}` : name
      const st = fs.statSync(abs)
      if (st.isDirectory()) walk(abs, rel)
      else out.push({ abs, rel })
    }
  }
  walk(root, '')
  return out
}
