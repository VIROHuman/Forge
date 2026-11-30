import { env } from '@/lib/env'
import type {
  AgentDefinition,
  AnswerPayload,
  CaseResult,
  ChatResponse,
  EvalCase,
  GroundabilityReport,
  Health,
  Question,
  Report,
  Requirements,
  RunDetail,
  RunEvent,
  RunOptions,
  RunSummary,
  Stats,
  SystemStatus,
  ToolInfo,
  RunProgress,
} from './types'

export interface ForgeApi {
  getHealth(): Promise<Health>
  getTools(): Promise<ToolInfo[]>
  createRun(brief: string, files: File[], options: RunOptions): Promise<{ runId: string }>
  listRuns(): Promise<RunSummary[]>
  getRun(id: string): Promise<RunDetail>
  eventsUrl(runId: string): string
  getQuestions(runId: string): Promise<Question[]>
  postAnswers(runId: string, body: AnswerPayload): Promise<void>
  getRequirements(runId: string): Promise<Requirements>
  putRequirements(runId: string, req: Requirements): Promise<void>
  approveRequirements(runId: string): Promise<void>
  getGroundability(runId: string): Promise<GroundabilityReport>
  resume(runId: string, action: 'narrow' | 'abort' | 'continue'): Promise<void>
  cancelRun(runId: string): Promise<void>
  pauseRun(runId: string): Promise<void>
  killRun(runId: string): Promise<void>
  getAgent(runId: string): Promise<AgentDefinition>
  getAgentVersions(runId: string): Promise<AgentDefinition[]>
  getEvals(
    runId: string,
    filters?: { category?: string; split?: string },
  ): Promise<EvalCase[]>
  getResults(runId: string, iteration?: number): Promise<CaseResult[]>
  getIterations(runId: string): Promise<import('./types').Iteration[]>
  getReport(runId: string): Promise<Report>
  downloadArtifacts(runId: string): Promise<Blob>
  startRegression(runId: string, files: File[]): Promise<{ runId: string }>
  listAgents(): Promise<AgentDefinition[]>
  getAgentById(id: string): Promise<AgentDefinition>
  chat(agentId: string, body: { sessionId?: string; message: string }): Promise<ChatResponse>
  chatAdhoc(definition: File, files: File[], message: string): Promise<ChatResponse>
  getStats(): Promise<Stats>
  getSystemStatus(): Promise<SystemStatus>
  getProgress(runId: string): Promise<RunProgress>
  removeFromQueue(runId: string): Promise<void>
  subscribeEvents?(
    runId: string,
    onEvent: (e: RunEvent) => void,
    onError: (err: Error) => void,
  ): () => void
}

export function isMockMode() {
  return env().useMock
}

export function apiBase() {
  return env().apiUrl
}
