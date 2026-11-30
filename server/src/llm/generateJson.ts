import fs from 'node:fs'
import path from 'node:path'
import type { ZodType } from 'zod'
import { config } from '../config.js'
import type { Stage } from '../types.js'
import { extractFirstJson } from './extractJson.js'
import { createLiveClient, type ChatMessage, type LlmClient } from './client.js'
import type { LlmRole } from './modelRef.js'
import { wrapScheduled } from './scheduler.js'
import { BudgetExceeded, type RunBudget } from './budget.js'
import { maybeRun } from '../db/store.js'
import { Cancelled, Paused } from '../events.js'

function haltLlm(runId?: string) {
  if (!runId) return
  const rec = maybeRun(runId)
  if (!rec) return
  if (rec.killRequested || rec.summary.status === 'cancelled' || rec.summary.status === 'failed' || rec.abort?.signal.aborted) {
    throw new Cancelled()
  }
  if (rec.userPaused || rec.summary.status === 'paused') throw new Paused()
}

export interface CallLog {
  ts: string
  stage: Stage
  promptId: string
  tokens: number
  latencyMs: number
  repaired: boolean
  model: string
  error?: string
}

let client: LlmClient | undefined
const logs = new Map<string, CallLog[]>()

export function getLlm(): LlmClient {
  if (!client) client = wrapScheduled(createLiveClient())
  return client
}

export function setLlm(c: LlmClient) {
  client = wrapScheduled(c)
}

export function resetLlm() {
  client = undefined
}

export function renderPrompt(promptId: string, vars: Record<string, string>) {
  const file = path.join(config.promptsDir, `${promptId}.md`)
  if (!fs.existsSync(file)) throw new Error(`Missing prompt ${promptId}`)
  let text = fs.readFileSync(file, 'utf8')
  for (const [k, v] of Object.entries(vars)) {
    text = text.replaceAll(`{{${k}}}`, v)
  }
  return text
}

export function llmLogs(runId: string) {
  return logs.get(runId) ?? []
}

function pushLog(runId: string | undefined, log: CallLog) {
  if (!runId) return
  const list = logs.get(runId) ?? []
  list.push(log)
  logs.set(runId, list)
}

export async function generateJson<T>(
  promptId: string,
  vars: Record<string, string>,
  schema: ZodType<T>,
  opts: {
    runId?: string
    stage?: Stage
    budget?: RunBudget
    model?: string
    role?: LlmRole
    temperature?: number
    maxRepair?: number
  } = {},
): Promise<{ data: T; repaired: boolean; tokens: number; latencyMs: number }> {
  const prompt = renderPrompt(promptId, vars)
  const model = opts.model ?? config.genModel
  const role = opts.role ?? (opts.model === config.judgeModel ? 'judge' : 'gen')
  const maxRepair = opts.maxRepair ?? 2
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: 'Return ONE JSON object only. No markdown, no commentary. Small models: keep keys exact.',
    },
    { role: 'user', content: `PROMPT_ID=${promptId}\n\n${prompt}` },
  ]

  let repaired = false
  let tokens = 0
  let latencyMs = 0
  let lastErr = 'unknown'
  let usedModel = model

  for (let attempt = 0; attempt <= maxRepair; attempt++) {
    haltLlm(opts.runId)
    opts.budget?.assert()
    const t0 = Date.now()
    let text = ''
    try {
      const rec = opts.runId ? maybeRun(opts.runId) : undefined
      const res = await getLlm().chat(messages, {
        model,
        temperature: opts.temperature ?? 0,
        json: true,
        signal: rec?.abort?.signal,
        role,
      })
      text = res.text
      usedModel = res.model ?? model
      tokens += res.tokens
      latencyMs += res.latencyMs
      opts.budget?.add(res.tokens)
    } catch (e) {
      if (e instanceof BudgetExceeded || e instanceof Cancelled || e instanceof Paused) throw e
      if (e instanceof Error && e.name === 'AbortError') throw new Cancelled()
      if (e instanceof Error && /All models failed/.test(e.message)) throw e
      lastErr = e instanceof Error ? e.message : String(e)
      latencyMs += Date.now() - t0
      continue
    }

    try {
      const parsed = JSON.parse(extractFirstJson(text))
      const data = schema.parse(parsed)
      pushLog(opts.runId, {
        ts: new Date().toISOString(),
        stage: opts.stage ?? 'intake',
        promptId,
        tokens,
        latencyMs,
        repaired,
        model: usedModel,
      })
      return { data, repaired, tokens, latencyMs }
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e)
      repaired = true
      messages.push({ role: 'assistant', content: text.slice(0, 4000) })
      messages.push({
        role: 'user',
        content: `Your output failed validation:\n${lastErr}\nReturn corrected JSON only that matches the schema.`,
      })
    }
  }

  pushLog(opts.runId, {
    ts: new Date().toISOString(),
    stage: opts.stage ?? 'intake',
    promptId,
    tokens,
    latencyMs,
    repaired: true,
    model,
    error: lastErr,
  })
  throw new Error(`generateJson(${promptId}) failed: ${lastErr}`)
}

export async function generateText(
  promptId: string,
  vars: Record<string, string>,
  opts: { runId?: string; stage?: Stage; budget?: RunBudget; model?: string } = {},
) {
  const prompt = renderPrompt(promptId, vars)
  haltLlm(opts.runId)
  opts.budget?.assert()
  const rec = opts.runId ? maybeRun(opts.runId) : undefined
  const res = await getLlm().chat(
    [
      { role: 'system', content: 'Be concise. Use only the supplied context.' },
      { role: 'user', content: prompt },
    ],
    { model: opts.model ?? config.genModel, temperature: 0.1, signal: rec?.abort?.signal, role: 'gen' },
  )
  opts.budget?.add(res.tokens)
  pushLog(opts.runId, {
    ts: new Date().toISOString(),
    stage: opts.stage ?? 'generation',
    promptId,
    tokens: res.tokens,
    latencyMs: res.latencyMs,
    repaired: false,
    model: res.model ?? opts.model ?? config.genModel,
  })
  return res.text
}
