export type LlmProvider = 'gemini' | 'deepseek'
export type LlmRole = 'gen' | 'judge' | 'embed'

export interface ModelRef {
  provider: LlmProvider
  id: string
  raw: string
  label: string
}

const GEMINI_ALIASES: Record<string, string> = {
  'flash-lite': 'gemini-3.1-flash-lite',
  flash: 'gemini-2.0-flash',
  'gemini-3.1-flash-lite': 'gemini-3.1-flash-lite',
  embedding: 'gemini-embedding-2',
  'embedding-2': 'gemini-embedding-2',
  'gemini-embedding-2': 'gemini-embedding-2',
}

const DEEPSEEK_ALIASES: Record<string, string> = {
  chat: 'deepseek-flash',
  'deepseek-chat': 'deepseek-flash',
  flash: 'deepseek-flash',
  'deepseek-flash': 'deepseek-flash',
  'v4-flash': 'deepseek-flash',
  'deepseek-v4-flash': 'deepseek-flash',
  reasoner: 'deepseek-flash',
  'deepseek-reasoner': 'deepseek-flash',
  pro: 'deepseek-v4-pro',
  'deepseek-v4-pro': 'deepseek-v4-pro',
}

export function parseModelRef(raw: string): ModelRef {
  const s = raw.trim()
  if (!s) throw new Error('Empty model ref')
  if (s.startsWith('deepseek:')) {
    const alias = s.slice('deepseek:'.length).trim()
    const id = DEEPSEEK_ALIASES[alias] ?? alias
    return { provider: 'deepseek', id, raw: s, label: `deepseek:${id}` }
  }
  if (s.startsWith('gemini:')) {
    const alias = s.slice('gemini:'.length).trim()
    const id = GEMINI_ALIASES[alias] ?? (alias.startsWith('gemini-') || alias.includes('embedding') ? alias : `gemini-${alias}`)
    return { provider: 'gemini', id, raw: s, label: `gemini:${alias}` }
  }
  if (s.startsWith('deepseek')) {
    const id = DEEPSEEK_ALIASES[s] ?? s
    return { provider: 'deepseek', id, raw: s, label: `deepseek:${id}` }
  }
  if (s.startsWith('gemini') || /embed/i.test(s)) {
    const id = GEMINI_ALIASES[s] ?? s
    return { provider: 'gemini', id, raw: s, label: `gemini:${s}` }
  }
  throw new Error(`Unknown model ref "${s}". Use gemini:… or deepseek:…`)
}

export function parseModelList(value: string | undefined, fallback: string): ModelRef[] {
  const src = (value ?? fallback).trim()
  if (!src) return [parseModelRef(fallback)]
  return src
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map(parseModelRef)
}

export function parseLlmModelsJson(json: string | undefined): Partial<Record<LlmRole, ModelRef[]>> | undefined {
  if (!json?.trim()) return undefined
  try {
    const parsed = JSON.parse(json) as Partial<Record<LlmRole, string[]>>
    const out: Partial<Record<LlmRole, ModelRef[]>> = {}
    for (const role of ['gen', 'judge', 'embed'] as LlmRole[]) {
      if (Array.isArray(parsed[role]) && parsed[role]!.length) {
        out[role] = parsed[role]!.map(parseModelRef)
      }
    }
    return out
  } catch {
    throw new Error(
      'LLM_MODELS must be JSON like {"gen":["gemini:flash-lite","deepseek:deepseek-flash"],"judge":["deepseek:deepseek-flash"],"embed":["gemini:embedding-2"]}',
    )
  }
}

export function rotateChain(chain: ModelRef[], explicit?: string): ModelRef[] {
  if (!explicit || !chain.length) return chain
  const want = (() => {
    try {
      return parseModelRef(explicit)
    } catch {
      return undefined
    }
  })()
  if (!want) return chain
  const idx = chain.findIndex((m) => m.id === want.id || m.label === want.label || m.raw === explicit)
  if (idx <= 0) {
    if (idx === 0) return chain
    return [want, ...chain.filter((m) => m.id !== want.id)]
  }
  return [...chain.slice(idx), ...chain.slice(0, idx)]
}

export function formatChain(chain: ModelRef[]) {
  return chain.map((m) => m.label).join(' → ')
}
