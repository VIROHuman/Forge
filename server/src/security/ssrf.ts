const ALLOW = new Set(['api.open-meteo.com', 'geocoding-api.open-meteo.com'])

export function isPrivateHostname(host: string) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.localhost')) return true
  if (h === '::1' || h === '0.0.0.0') return true
  if (h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (m) {
    const a = Number(m[1])
    const b = Number(m[2])
    if (a === 10 || a === 127 || a === 0) return true
    if (a === 169 && b === 254) return true
    if (a === 192 && b === 168) return true
    if (a === 172 && b >= 16 && b <= 31) return true
  }
  return false
}

export function assertAllowedUrl(url: string) {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    throw new Error('Invalid URL')
  }
  if (u.protocol !== 'https:') throw new Error('Only https is allowed')
  if (!ALLOW.has(u.hostname)) throw new Error(`Host ${u.hostname} is not on the allow-list`)
  if (isPrivateHostname(u.hostname)) throw new Error('Private hosts are blocked')
  return u
}
