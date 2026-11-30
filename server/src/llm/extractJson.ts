export function extractFirstJson(text: string): string {
  const stripped = text.replace(/```json/gi, '```')
  const fence = stripped.match(/```\s*([\s\S]*?)```/)
  const body = fence ? fence[1] : stripped
  const obj = body.indexOf('{')
  const arr = body.indexOf('[')
  let start = -1
  let open = '{'
  let close = '}'
  if (obj === -1 && arr === -1) throw new Error('No JSON object in model output')
  if (arr === -1 || (obj !== -1 && obj < arr)) {
    start = obj
  } else {
    start = arr
    open = '['
    close = ']'
  }
  let depth = 0
  let inStr = false
  let escape = false
  for (let i = start; i < body.length; i++) {
    const ch = body[i]
    if (inStr) {
      if (escape) escape = false
      else if (ch === '\\') escape = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === open) depth++
    else if (ch === close) {
      depth--
      if (depth === 0) return body.slice(start, i + 1)
    }
  }
  throw new Error('Unbalanced JSON in model output')
}

export function tryParseJson(text: string): unknown {
  return JSON.parse(extractFirstJson(text))
}
