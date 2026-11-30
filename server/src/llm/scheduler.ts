import { AsyncLocalStorage } from 'node:async_hooks'
import { config } from '../config.js'
import type { ChatMessage, LlmClient, LlmResult } from './client.js'

export type LlmLane = 'interactive' | 'batch'

export interface LlmCallContext {
  lane: LlmLane
  runId?: string
  signal?: AbortSignal
}

export const llmContext = new AsyncLocalStorage<LlmCallContext>()

export interface SchedulerMeta {
  busy: boolean
  activeRunId: string | null
  lane: LlmLane | null
}

type Task<T> = {
  lane: LlmLane
  runId?: string
  fn: () => Promise<T>
  resolve: (v: T) => void
  reject: (e: unknown) => void
  signal?: AbortSignal
}

const interactive: Task<unknown>[] = []
const batch: Task<unknown>[] = []
let active = 0
let currentRunId: string | null = null
let currentLane: LlmLane | null = null

export function schedulerMeta(): SchedulerMeta {
  return { busy: active > 0 || batch.length > 0, activeRunId: currentRunId, lane: currentLane }
}

export function isBatchBusy() {
  return currentLane === 'batch' || (active > 0 && currentLane !== 'interactive' && batch.length > 0) || currentLane === 'batch'
}

export function batchHolderRunId() {
  return currentLane === 'batch' ? currentRunId : null
}

export function resetScheduler() {
  interactive.length = 0
  batch.length = 0
  active = 0
  currentRunId = null
  currentLane = null
}

export function runWithLlmContext<T>(ctx: LlmCallContext, fn: () => Promise<T>) {
  return llmContext.run(ctx, fn)
}

export async function schedule<T>(fn: () => Promise<T>, opts?: { lane?: LlmLane; runId?: string; signal?: AbortSignal }): Promise<T> {
  const store = llmContext.getStore()
  const lane = opts?.lane ?? store?.lane ?? 'batch'
  const runId = opts?.runId ?? store?.runId
  const signal = opts?.signal ?? store?.signal
  return new Promise<T>((resolve, reject) => {
    const task: Task<T> = { lane, runId, fn, resolve, reject, signal }
    if (lane === 'interactive') interactive.push(task as Task<unknown>)
    else batch.push(task as Task<unknown>)
    pump()
  })
}

function pump() {
  while (active < config.llmConcurrency) {
    const next =
      interactive.shift() ?? (config.lockMode === 'smart' || interactive.length === 0 ? batch.shift() : undefined)
    if (!next) return
    if (next.signal?.aborted) {
      next.reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
      continue
    }
    active++
    currentRunId = next.runId ?? null
    currentLane = next.lane
    const timeout = config.llmCallTimeoutMs
    void Promise.race([
      next.fn(),
      sleepReject(timeout, next.signal),
    ])
      .then((v) => next.resolve(v))
      .catch((e) => next.reject(e))
      .finally(() => {
        active--
        if (active === 0) {
          currentRunId = null
          currentLane = null
        }
        pump()
      })
  }
}

function sleepReject(ms: number, signal?: AbortSignal) {
  return new Promise<never>((_, reject) => {
    const t = setTimeout(() => reject(new Error(`LLM call timed out after ${ms}ms`)), ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
    })
  })
}

export function wrapScheduled(inner: LlmClient): LlmClient {
  return {
    async chat(messages: ChatMessage[], opts) {
      const signal = opts?.signal ?? llmContext.getStore()?.signal
      return schedule(() => inner.chat(messages, { ...opts, signal }), { signal })
    },
    async embed(texts: string[], opts?: { signal?: AbortSignal }) {
      const signal = opts?.signal ?? llmContext.getStore()?.signal
      return schedule(() => inner.embed(texts, { signal }), { signal })
    },
  }
}

export type { LlmResult }
