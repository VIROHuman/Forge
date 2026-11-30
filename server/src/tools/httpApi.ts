import { assertAllowedUrl } from '../security/ssrf.js'

export { assertAllowedUrl }

export async function httpApi(args: { url: string; method?: string }) {
  const u = assertAllowedUrl(args.url)
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 8000)
  try {
    const res = await fetch(u, {
      method: args.method ?? 'GET',
      signal: ctrl.signal,
      redirect: 'manual',
      headers: { Accept: 'application/json,text/plain,*/*' },
    })
    if (res.status >= 300 && res.status < 400) {
      throw new Error('Redirects are blocked')
    }
    const buf = await res.arrayBuffer()
    const text = Buffer.from(buf.slice(0, 4000)).toString('utf8')
    return { status: res.status, body: text }
  } finally {
    clearTimeout(t)
  }
}
