import { nanoid } from 'nanoid'

export function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function tokens(s: string) {
  return normalize(s)
    .split(' ')
    .filter((t) => t.length > 2)
}

export function ngrams(s: string, n = 3) {
  const t = tokens(s)
  const out: string[] = []
  for (let i = 0; i <= t.length - n; i++) out.push(t.slice(i, i + n).join(' '))
  return out
}

export function ngramOverlap(a: string, b: string, n = 3) {
  const A = new Set(ngrams(a, n))
  const B = ngrams(b, n)
  if (!B.length || !A.size) return 0
  let hit = 0
  for (const g of B) if (A.has(g)) hit++
  return hit / B.length
}

export function lexicalOverlap(query: string, doc: string) {
  const q = new Set(tokens(query))
  const d = tokens(doc)
  if (!q.size || !d.length) return 0
  let hit = 0
  for (const t of d) if (q.has(t)) hit++
  return hit / Math.max(q.size, 1)
}

export function fuzzyIncludes(hay: string, needle: string) {
  const h = normalize(hay)
  const n = normalize(needle)
  if (!n) return false
  if (h.includes(n)) return true
  const nt = tokens(n)
  if (nt.length <= 2) return h.includes(n)
  let hits = 0
  for (const t of nt) if (h.includes(t)) hits++
  return hits / nt.length >= 0.7
}

export function cosine(a: number[], b: number[]) {
  let dot = 0
  let na = 0
  let nb = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (!na || !nb) return 0
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}

export function hashEmbed(text: string, dim = 768): number[] {
  const v = new Array<number>(dim).fill(0)
  const toks = tokens(text)
  for (const t of toks) {
    let h = 2166136261
    for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619)
    const i = Math.abs(h) % dim
    v[i] += 1
    v[(i + 31) % dim] += 0.5
  }
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1
  return v.map((x) => x / n)
}

export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n <= 0) return [0, 0]
  const p = k / n
  const z2 = z * z
  const denom = 1 + z2 / n
  const centre = p + z2 / (2 * n)
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)
  return [Math.max(0, (centre - margin) / denom), Math.min(1, (centre + margin) / denom)]
}

export function id(prefix: string) {
  return `${prefix}_${nanoid(21)}`
}

export function truncateQuestions<T>(qs: T[], max = 5): T[] {
  return qs.slice(0, max)
}
