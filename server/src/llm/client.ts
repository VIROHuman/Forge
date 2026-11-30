import { config } from '../config.js'
import type { RunBudget } from './budget.js'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface LlmResult {
  text: string
  tokens: number
  latencyMs: number
}

export interface LlmClient {
  chat(
    messages: ChatMessage[],
    opts?: { model?: string; temperature?: number; json?: boolean; signal?: AbortSignal },
  ): Promise<LlmResult>
  embed(texts: string[], opts?: { signal?: AbortSignal }): Promise<number[][]>
}

function apiRoot() {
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

export function createLiveClient(): LlmClient {
  return {
    async chat(messages, opts = {}) {
      if (!config.llmApiKey) throw new Error('LLM_API_KEY is missing. Add your Gemini API key to server/.env')
      const model = opts.model ?? config.genModel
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
      const res = await fetch(`${apiRoot()}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: geminiHeaders(),
        signal: opts.signal,
        body: JSON.stringify({
          systemInstruction: system ? { parts: [{ text: system }] } : undefined,
          contents,
          generationConfig: {
            temperature: opts.temperature ?? 0.2,
            responseMimeType: opts.json ? 'application/json' : 'text/plain',
          },
        }),
      })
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
      }
    },
    async embed(texts, opts) {
      if (!config.llmApiKey) throw new Error('LLM_API_KEY is missing. Add your Gemini API key to server/.env')
      const model = config.embedModel
      const res = await fetch(`${apiRoot()}/models/${encodeURIComponent(model)}:batchEmbedContents`, {
        method: 'POST',
        headers: geminiHeaders(),
        signal: opts?.signal,
        body: JSON.stringify({
          requests: texts.map((text) => ({
            model: `models/${model}`,
            content: { parts: [{ text }] },
            outputDimensionality: 768,
          })),
        }),
      })
      if (!res.ok) throw new Error(`Gemini embed ${res.status}: ${await readError(res)}`)
      const json = (await res.json()) as { embeddings?: { values: number[] }[] }
      const vecs = json.embeddings?.map((e) => e.values) ?? []
      if (vecs.length !== texts.length) throw new Error('Gemini embed returned the wrong number of vectors')
      return vecs
    },
  }
}

export async function pingLlm(): Promise<boolean> {
  if (!config.llmApiKey) return false
  try {
    const r = await fetch(`${apiRoot()}/models/${encodeURIComponent(config.genModel)}`, {
      headers: geminiHeaders(),
    })
    return r.ok
  } catch {
    return false
  }
}

export function trackBudget(budget: RunBudget | undefined, tokens: number) {
  budget?.add(tokens)
}
