const ALLOWED = /^[0-9+\-*/().%\s]+$/

export function calculator(expression: string): { result: number } {
  const expr = expression.replace(/\s/g, '')
  if (!ALLOWED.test(expr) || expr.length > 120) throw new Error('Unsafe calculator expression')
  if (/[*/]{2,}|[+]{2,}/.test(expr)) throw new Error('Unsafe calculator expression')
  const value = evaluate(expr)
  if (!Number.isFinite(value)) throw new Error('Non-finite result')
  return { result: Math.round(value * 1e6) / 1e6 }
}

function evaluate(expr: string): number {
  const tokens = tokenize(expr)
  let i = 0
  function peek() {
    return tokens[i]
  }
  function eat(t?: string) {
    const cur = tokens[i]
    if (t && cur !== t) throw new Error('parse')
    i++
    return cur
  }
  function parseExpr(): number {
    let v = parseTerm()
    while (peek() === '+' || peek() === '-') {
      const op = eat()
      const r = parseTerm()
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  function parseTerm(): number {
    let v = parseFactor()
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = eat()
      const r = parseFactor()
      v = op === '*' ? v * r : op === '%' ? v % r : v / r
    }
    return v
  }
  function parseFactor(): number {
    if (peek() === '-') {
      eat()
      return -parseFactor()
    }
    if (peek() === '(') {
      eat('(')
      const v = parseExpr()
      eat(')')
      return v
    }
    const n = Number(eat())
    if (Number.isNaN(n)) throw new Error('NaN')
    return n
  }
  const out = parseExpr()
  if (i !== tokens.length) throw new Error('trailing')
  return out
}

function tokenize(expr: string) {
  const out: string[] = []
  let i = 0
  while (i < expr.length) {
    const ch = expr[i]
    if ('+-*/()%'.includes(ch)) {
      out.push(ch)
      i++
    } else {
      let s = ''
      while (i < expr.length && /[0-9.]/.test(expr[i])) s += expr[i++]
      if (!s) throw new Error('token')
      out.push(s)
    }
  }
  return out
}
