import { config } from '../config.js'
import { maybeRun } from '../db/store.js'
import { Cancelled, Paused, emit, throwIfStopped } from '../events.js'
import { BudgetExceeded, type RunBudget } from './budget.js'
import { formatChain, rotateChain, type LlmRole, type ModelRef } from './modelRef.js'
import { llmContext } from './scheduler.js'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface LlmResult {
  text: string
  tokens: number
  latencyMs: number
  model?: string
}

export interface LlmClient {
  chat(
    messages: ChatMessage[],
    opts?: { model?: string; temperature?: number; json?: boolean; signal?: AbortSignal; role?: LlmRole },
  ): Promise<LlmResult>
  embed(texts: string[], opts?: { signal?: AbortSignal }): Promise<number[][]>
}

const skipUntil = new Map<string, number>()

function geminiRoot() {
  return config.llmBaseUrl.replace(/\/$/, '')
}

function geminiHeaders() {
  return {
    'Content-Type': 'application/json',
    'x-goog-api-key': config.llmApiKey,
  }
}

async function readError(res: Response) {
  const err = await res.text()
  return err.slice(0, 500)
}

function shouldFallback(e: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return false
  if (e instanceof Cancelled || e instanceof Paused || e instanceof BudgetExceeded) return false
  if (e instanceof Error && (e.name === 'AbortError' || e.message === 'Run cancelled' || e.message === 'Aborted')) return false
  return true
}

export function isTransientLlmError(e: unknown): boolean {
  const name = e instanceof Error ? e.name : ''
  const m = e instanceof Error ? e.message : String(e)
  if (name === 'TimeoutError' || name === 'AbortError') return /timeout/i.test(m) || name === 'TimeoutError'
  return /fetch failed|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ECONNRESET|503|429|UNAVAILABLE|high demand|overloaded|rate[- ]?limit|socket|network|empty response|try again later/i.test(
    m,
  )
}

function skipMsFor(e: unknown, ref: ModelRef) {
  const m = e instanceof Error ? e.message : String(e)
  if (/401|authentication|invalid.*api key/i.test(m)) return 60 * 60_000
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET/i.test(m)) return 8_000
  if (/429|rate[- ]?limit/i.test(m)) return 40_000
  if (/503|UNAVAILABLE|high demand|overloaded/i.test(m)) return 15_000
  return 6_000
}

function combinedSignal(user?: AbortSignal, timeoutMs = config.llmCallTimeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs)
  if (!user) return timeout
  return AbortSignal.any([user, timeout])
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
      return
    }
    const t = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t)
        reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
      },
      { once: true },
    )
  })
}

function noteFallback(message: string) {
  const runId = llmContext.getStore()?.runId
  if (!runId) return
  const rec = maybeRun(runId)
  if (!rec) return
  emit(rec, rec.summary.currentStage, message, 'info')
}

function markSkip(ref: ModelRef, ms = 30_000) {
  skipUntil.set(ref.label, Date.now() + ms)
}

function isSkipped(ref: ModelRef) {
  const until = skipUntil.get(ref.label)
  if (!until) return false
  if (Date.now() >= until) {
    skipUntil.delete(ref.label)
    return false
  }
  return true
}


function providerReady(ref: ModelRef) {
  if (ref.provider === 'gemini') return Boolean(config.llmApiKey)
  if (ref.provider === 'deepseek') return Boolean(config.deepseekApiKey)
  return true
}

function chainFor(role: LlmRole, explicit?: string): ModelRef[] {
  const base = role === 'judge' ? config.judgeModels : role === 'embed' ? config.embedModels : config.genModels
  const ready = base.filter(providerReady)
  return rotateChain(ready.length ? ready : base, explicit)
}

async function geminiChat(
  ref: ModelRef,
  messages: ChatMessage[],
  opts: { temperature?: number; json?: boolean; signal?: AbortSignal },
): Promise<LlmResult> {
  if (!config.llmApiKey) throw new Error('LLM_API_KEY is missing for Gemini')
  const t0 = Date.now()
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n')
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }))
  const res = await fetch(`${geminiRoot()}/models/${encodeURIComponent(ref.id)}:generateContent`, {
    method: 'POST',
    headers: geminiHeaders(),
    signal: combinedSignal(opts.signal, 90_000),
    body: JSON.stringify({
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      contents,
      generationConfig: {
        temperature: opts.temperature ?? 0.2,
        responseMimeType: opts.json ? 'application/json' : 'text/plain',
      },
    }),
  })
  if (res.status === 429 || res.status === 503) markSkip(ref, 45_000)
  if (!res.ok) throw new Error(`Gemini chat ${res.status}: ${await readError(res)}`)
  const json = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[]
    usageMetadata?: { totalTokenCount?: number }
  }
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
  if (!text) throw new Error('Gemini returned an empty response')
  return {
    text,
    tokens: json.usageMetadata?.totalTokenCount ?? Math.ceil(text.length / 4),
    latencyMs: Date.now() - t0,
    model: ref.label,
  }
}

async function deepseekChat(
  ref: ModelRef,
  messages: ChatMessage[],
  opts: { temperature?: number; json?: boolean; signal?: AbortSignal },
): Promise<LlmResult> {
  if (!config.deepseekApiKey) throw new Error('DEEPSEEK_API_KEY is missing')
  const t0 = Date.now()
  const root = config.deepseekBaseUrl.replace(/\/v1$/, '')
  const res = await fetch(`${root}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.deepseekApiKey}`,
    },
    signal: combinedSignal(opts.signal, 90_000),
    body: JSON.stringify({
      model: ref.id,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature: opts.temperature ?? 0.2,
      stream: false,
      response_format: opts.json ? { type: 'json_object' } : undefined,
    }),
  })
  if (res.status === 429 || res.status === 503) markSkip(ref, 30_000)
  if (!res.ok) throw new Error(`DeepSeek chat ${res.status}: ${await readError(res)}`)
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[]
    usage?: { total_tokens?: number }
  }
  const text = json.choices?.[0]?.message?.content ?? ''
  if (!text) throw new Error('DeepSeek returned an empty response')
  return {
    text,
    tokens: json.usage?.total_tokens ?? Math.ceil(text.length / 4),
    latencyMs: Date.now() - t0,
    model: ref.label,
  }
}

async function geminiEmbed(ref: ModelRef, texts: string[], signal?: AbortSignal): Promise<number[][]> {
  if (!config.llmApiKey) throw new Error('LLM_API_KEY is missing for Gemini')
  const res = await fetch(`${geminiRoot()}/models/${encodeURIComponent(ref.id)}:batchEmbedContents`, {
    method: 'POST',
    headers: geminiHeaders(),
    signal: combinedSignal(signal),
    body: JSON.stringify({
      requests: texts.map((text) => ({
        model: `models/${ref.id}`,
        content: { parts: [{ text }] },
        outputDimensionality: 768,
      })),
    }),
  })
  if (res.status === 429 || res.status === 503) markSkip(ref, 45_000)
  if (!res.ok) throw new Error(`Gemini embed ${res.status}: ${await readError(res)}`)
  const json = (await res.json()) as { embeddings?: { values: number[] }[] }
  const vecs = json.embeddings?.map((e) => e.values) ?? []
  if (vecs.length !== texts.length) throw new Error('Gemini embed returned the wrong number of vectors')
  return vecs
}

async function chatWith(ref: ModelRef, messages: ChatMessage[], opts: { temperature?: number; json?: boolean; signal?: AbortSignal }) {
  if (ref.provider === 'deepseek') return deepseekChat(ref, messages, opts)
  return geminiChat(ref, messages, opts)
}

async function embedWith(ref: ModelRef, texts: string[], signal?: AbortSignal) {
  if (ref.provider === 'deepseek') throw new Error('DeepSeek does not provide embeddings; use gemini:embedding-2')
  return geminiEmbed(ref, texts, signal)
}

async function runChain<T>(
  chain: ModelRef[],
  signal: AbortSignal | undefined,
  fn: (ref: ModelRef) => Promise<T>,
): Promise<T> {
  const started = Date.now()
  const rec = llmContext.getStore()?.runId ? maybeRun(llmContext.getStore()!.runId!) : undefined
  const remainingBudgetMs = rec?.budget ? Math.max(5_000, (rec.budget.maxSeconds - rec.budget.seconds()) * 1000) : 8 * 60_000
  const deadline = started + Math.min(remainingBudgetMs, 8 * 60_000)
  let round = 0
  let lastErrors: string[] = []

  while (Date.now() < deadline) {
    if (signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' })
    if (rec) {
      throwIfStopped(rec)
      rec.budget?.assert()
    }
    lastErrors = []
    const ordered = [...chain.filter((r) => !isSkipped(r)), ...chain.filter((r) => isSkipped(r))]
    for (const ref of ordered) {
      if (signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' })
      try {
        const out = await fn(ref)
        if (round > 0) noteFallback(`Resumed on ${ref.label} after provider failover.`)
        return out
      } catch (e) {
        if (!shouldFallback(e, signal)) throw e
        markSkip(ref, skipMsFor(e, ref))
        const msg = `${ref.label}: ${e instanceof Error ? e.message : String(e)}`
        lastErrors.push(msg)
        const next = ordered.find((m) => m.label !== ref.label && !isSkipped(m)) ?? chain.find((m) => m.label !== ref.label)
        noteFallback(
          next
            ? `${ref.label} unavailable. Switching to ${next.label} without stopping the run.`
            : `${ref.label} unavailable. Waiting, then retrying the model chain.`,
        )
      }
    }
    const canRetry = lastErrors.some((line) => isTransientLlmError(new Error(line)))
    if (!canRetry) break
    round += 1
    const wait = Math.min(20_000, 1500 * 2 ** Math.min(round, 4))
    noteFallback(`All listed models busy or unreachable. Retrying in ${Math.round(wait / 1000)}s (run stays alive).`)
    await sleep(wait, signal)
  }
  throw new Error(`All models failed (${formatChain(chain)}). ${lastErrors.join(' | ')}`)
}

export function createLiveClient(): LlmClient {
  return {
    async chat(messages, opts = {}) {
      const role: LlmRole = opts.role ?? (opts.model && config.judgeModels.some((m) => m.id === opts.model || m.label === opts.model || m.raw === opts.model) ? 'judge' : 'gen')
      const chain = chainFor(role, opts.model)
      return runChain(chain, opts.signal, (ref) =>
        chatWith(ref, messages, { temperature: opts.temperature, json: opts.json, signal: opts.signal }),
      )
    },
    async embed(texts, opts) {
      return runChain(chainFor('embed'), opts?.signal, (ref) => embedWith(ref, texts, opts?.signal))
    },
  }
}

export async function pingLlm(): Promise<boolean> {
  const probes: Promise<boolean>[] = []
  const firstGen = config.genModels[0]
  if (firstGen?.provider === 'gemini' && config.llmApiKey) {
    probes.push(
      fetch(`${geminiRoot()}/models/${encodeURIComponent(firstGen.id)}`, { headers: geminiHeaders() })
        .then((r) => r.ok)
        .catch(() => false),
    )
  }
  if (config.deepseekApiKey && [...config.genModels, ...config.judgeModels].some((m) => m.provider === 'deepseek')) {
    const root = config.deepseekBaseUrl.replace(/\/v1$/, '')
    probes.push(
      fetch(`${root}/models`, { headers: { Authorization: `Bearer ${config.deepseekApiKey}` } })
        .then((r) => r.ok)
        .catch(() => false),
    )
  }
  if (!probes.length) return false
  const results = await Promise.all(probes)
  return results.some(Boolean)
}

export function trackBudget(budget: RunBudget | undefined, tokens: number) {
  budget?.add(tokens)
}

export function needsGeminiKey() {
  return [...config.genModels, ...config.judgeModels, ...config.embedModels].some((m) => m.provider === 'gemini')
}
