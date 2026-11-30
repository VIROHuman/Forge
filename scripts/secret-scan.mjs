import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const SKIP = new Set(['node_modules', 'dist', '.git', 'artifacts'])
const PATTERNS = [
  /\bsk-[A-Za-z0-9]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /postgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@/,
  /-----BEGIN (?:RSA )?PRIVATE KEY-----/,
]
const ALLOW = ['server/.env.example', '.env.example']

const hits = []

function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(ent.name)) continue
    const p = path.join(dir, ent.name)
    if (ent.isDirectory()) walk(p)
    else if (/\.(ts|tsx|js|mjs|json|md|txt|env|yml|yaml)$/i.test(ent.name)) scan(p)
  }
}

function scan(file) {
  const rel = path.relative(ROOT, file).replaceAll('\\', '/')
  if (ALLOW.includes(rel) || rel.endsWith('.example')) return
  const text = fs.readFileSync(file, 'utf8')
  for (const re of PATTERNS) {
    if (re.test(text)) hits.push(`${rel} matches ${re}`)
  }
}

walk(ROOT)
if (hits.length) {
  console.error('Secret scan failed:\n' + hits.join('\n'))
  process.exit(1)
}
console.log('Secret scan passed.')
