import path from 'node:path'
import { nanoid } from 'nanoid'
import { config } from '../config.js'

const EXT = new Set(['.pdf', '.csv', '.txt', '.md', '.docx'])

export function safeStoredName(original: string) {
  const leaf = original.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? 'file'
  const base = leaf.replace(/[^A-Za-z0-9._-]/g, '_')
  const ext = path.posix.extname(base).toLowerCase()
  const stem = path.posix
    .basename(base, ext)
    .replace(/^\.+/, '')
    .replace(/\.\./g, '_')
    .slice(0, 80) || 'file'
  return `${nanoid(12)}-${stem}${EXT.has(ext) ? ext : '.bin'}`
}

export function validateUpload(file: { originalname: string; buffer: Buffer; mimetype?: string }) {
  const ext = path.extname(file.originalname).toLowerCase()
  if (!EXT.has(ext)) {
    throw Object.assign(new Error(`File type ${ext || '(none)'} is not allowed`), { code: 'bad_type' })
  }
  const max = config.maxUploadMb * 1024 * 1024
  if (file.buffer.length > max) {
    throw Object.assign(new Error(`File exceeds ${config.maxUploadMb}MB`), { code: 'too_large' })
  }
  const head = file.buffer.subarray(0, 8)
  if (ext === '.pdf') {
    if (head.toString('utf8', 0, 4) !== '%PDF') throw Object.assign(new Error('PDF magic bytes missing'), { code: 'bad_type' })
    if (file.buffer.length > 40 * 1024 * 1024) throw Object.assign(new Error('PDF too large'), { code: 'too_large' })
  }
  if (ext === '.docx') {
    if (head[0] !== 0x50 || head[1] !== 0x4b) throw Object.assign(new Error('DOCX must be a zip/OOXML file'), { code: 'bad_type' })
  }
  if (ext === '.csv' || ext === '.txt' || ext === '.md') {
    if (file.buffer.includes(0) && file.buffer.indexOf(0) < 512) {
      throw Object.assign(new Error('Binary content not allowed for text uploads'), { code: 'bad_type' })
    }
  }
  return true
}
