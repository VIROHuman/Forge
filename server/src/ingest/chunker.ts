export function chunkText(text: string, size = 800, overlap = 120): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim()
  if (!clean) return []
  const paras = clean.split(/\n{2,}/)
  const blocks: string[] = []
  let buf = ''
  for (const p of paras) {
    if ((buf + '\n\n' + p).length > size && buf) {
      blocks.push(buf.trim())
      const keep = buf.slice(-overlap)
      buf = keep + '\n\n' + p
    } else {
      buf = buf ? buf + '\n\n' + p : p
    }
  }
  if (buf.trim()) blocks.push(buf.trim())
  const out: string[] = []
  for (const b of blocks) {
    if (b.length <= size * 1.5) out.push(b)
    else {
      for (let i = 0; i < b.length; i += size - overlap) {
        out.push(b.slice(i, i + size))
      }
    }
  }
  return out.filter(Boolean)
}
