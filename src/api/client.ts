import { getClientId } from '@/lib/clientId'
import { notify } from '@/lib/notify'
import { apiBase, type ForgeApi } from './contract'
import type {
  AgentDefinition,
  AnswerPayload,
  CaseResult,
  ChatResponse,
  EvalCase,
  GroundabilityReport,
  Health,
  Iteration,
  Question,
  Report,
  Requirements,
  RunDetail,
  RunSummary,
  Stats,
  ToolInfo,
} from './types'

export class ApiError extends Error {
  status: number
  code?: string
  retryAfter?: number
  constructor(message: string, status: number, code?: string, retryAfter?: number) {
    super(message)
    this.status = status
    this.code = code
    this.retryAfter = retryAfter
  }
}

function withClientHeaders(init?: RequestInit): Headers {
  const h = new Headers(init?.headers)
  h.set('X-Client-Id', getClientId())
  return h
}

let last429 = 0
function noteRateLimit(seconds: number) {
  const now = Date.now()
  if (now - last429 < 800) return
  last429 = now
  notify.error(`Rate limited. Try again in ${seconds}s.`)
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, { ...init, headers: withClientHeaders(init) })
  if (res.status === 429) {
    const retry = Number(res.headers.get('Retry-After') || '30')
    let code = 'rate_limited'
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string } }
      code = body.error?.code || code
      noteRateLimit(retry)
      throw new ApiError(body.error?.message || 'Rate limited', 429, code, retry)
    } catch (e) {
      if (e instanceof ApiError) throw e
      noteRateLimit(retry)
      throw new ApiError('Rate limited', 429, 'rate_limited', retry)
    }
  }
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText)
    let message = text || `Request failed (${res.status})`
    let code: string | undefined
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string; code?: string } }
      if (parsed.error?.message) message = parsed.error.message
      code = parsed.error?.code
    } catch {
      /* raw */
    }
    if (code === 'model_busy' || code === 'run_locked' || code === 'queue_full') notify.error(message)
    throw new ApiError(message, res.status, code)
  }
  if (res.status === 204) return undefined as T
  const ct = res.headers.get('content-type') || ''
  if (ct.includes('application/json')) return res.json() as Promise<T>
  return undefined as T
}

export const liveApi: ForgeApi = {
  eventsUrl: (runId) => `${apiBase()}/runs/${runId}/events?clientId=${encodeURIComponent(getClientId())}`,
  getHealth: () => req<Health>('/health'),
  getTools: () => req<ToolInfo[]>('/tools'),
  getStats: () => req<Stats>('/stats'),
  getSystemStatus: () => req<import('./types').SystemStatus>('/system/status'),
  getProgress: (id) => req<import('./types').RunProgress>(`/runs/${id}/progress`),
  removeFromQueue: (id) => req<void>(`/runs/${id}/queue`, { method: 'DELETE' }),
  async createRun(brief, files, options) {
    const fd = new FormData()
    fd.append('brief', brief)
    fd.append('options', JSON.stringify(options))
    for (const f of files) fd.append('files[]', f)
    const key = crypto.randomUUID()
    return req<{ runId: string }>('/runs', { method: 'POST', body: fd, headers: { 'Idempotency-Key': key } })
  },
  listRuns: () => req<RunSummary[]>('/runs'),
  getRun: (id) => req<RunDetail>(`/runs/${id}`),
  getQuestions: (id) => req<Question[]>(`/runs/${id}/questions`),
  postAnswers: (id, body: AnswerPayload) =>
    req<void>(`/runs/${id}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  getRequirements: (id) => req<Requirements>(`/runs/${id}/requirements`),
  putRequirements: (id, reqBody) =>
    req<void>(`/runs/${id}/requirements`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reqBody),
    }),
  approveRequirements: (id) => req<void>(`/runs/${id}/requirements/approve`, { method: 'POST' }),
  getGroundability: (id) => req<GroundabilityReport>(`/runs/${id}/groundability`),
  resume: (id, action) =>
    req<void>(`/runs/${id}/resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    }),
  cancelRun: (id) => req<void>(`/runs/${id}/cancel`, { method: 'POST' }),
  pauseRun: (id) => req<void>(`/runs/${id}/pause`, { method: 'POST' }),
  killRun: (id) => req<void>(`/runs/${id}/kill`, { method: 'POST' }),
  getAgent: (id) => req<AgentDefinition>(`/runs/${id}/agent`),
  getAgentVersions: (id) => req<AgentDefinition[]>(`/runs/${id}/agent/versions`),
  getEvals: (id, filters) => {
    const q = new URLSearchParams()
    if (filters?.category) q.set('category', filters.category)
    if (filters?.split) q.set('split', filters.split)
    const s = q.toString()
    return req<EvalCase[]>(`/runs/${id}/evals${s ? `?${s}` : ''}`)
  },
  getResults: (id, iteration) => {
    const s = iteration === undefined ? '' : `?iteration=${iteration}`
    return req<CaseResult[]>(`/runs/${id}/results${s}`)
  },
  getIterations: (id) => req<Iteration[]>(`/runs/${id}/iterations`),
  getReport: (id) => req<Report>(`/runs/${id}/report`),
  async downloadArtifacts(id) {
    const res = await fetch(`${apiBase()}/runs/${id}/artifacts.zip`, { headers: withClientHeaders() })
    if (!res.ok) throw new Error('Could not download artifacts')
    return res.blob()
  },
  async startRegression(id, files) {
    const fd = new FormData()
    for (const f of files) fd.append('files[]', f)
    return req<{ runId: string }>(`/runs/${id}/regression`, { method: 'POST', body: fd })
  },
  listAgents: () => req<AgentDefinition[]>('/agents'),
  getAgentById: (id) => req<AgentDefinition>(`/agents/${id}`),
  chat: (agentId, body) =>
    req<ChatResponse>(`/agents/${agentId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  async chatAdhoc(definition, files, message) {
    const fd = new FormData()
    fd.append('definition', definition)
    fd.append('message', message)
    for (const f of files) fd.append('files[]', f)
    return req<ChatResponse>('/chat/adhoc', { method: 'POST', body: fd })
  },
}
