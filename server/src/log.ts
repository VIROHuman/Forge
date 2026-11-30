const SECRET_KEY = /key|token|secret|password|authorization|database_url|api_key/i

export function redactValue(value: unknown): unknown {
  if (typeof value === 'string') return redactString(value)
  if (Array.isArray(value)) return value.map(redactValue)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY.test(k) ? '[redacted]' : redactValue(v)
    }
    return out
  }
  return value
}

export function redactString(s: string) {
  return s
    .replace(/(authorization\s*[:=]\s*)\S+/gi, '$1[redacted]')
    .replace(/((?:api[_-]?key|llm_api_key|token|secret|password)\s*[:=]\s*)\S+/gi, '$1[redacted]')
    .replace(/(postgres(?:ql)?:\/\/)([^@\s]+)@/gi, '$1[redacted]@')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[redacted]')
}

export function logInfo(message: string, extra?: unknown) {
  if (extra === undefined) console.log(message)
  else console.log(message, redactValue(extra))
}

export function logError(message: string, extra?: unknown) {
  if (extra === undefined) console.error(message)
  else console.error(message, redactValue(extra))
}
