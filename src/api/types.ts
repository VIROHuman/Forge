export type RunStatus =
  | 'queued'
  | 'running'
  | 'awaiting_answers'
  | 'awaiting_approval'
  | 'blocked'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled'

export type Stage =
  | 'intake'
  | 'clarify'
  | 'requirements'
  | 'groundability'
  | 'generation'
  | 'evalgen'
  | 'baseline'
  | 'iteration'
  | 'report'

export interface RunSummary {
  id: string
  name: string
  brief: string
  status: RunStatus
  currentStage: Stage
  createdAt: string
  baselineScore?: number
  finalScore?: number
  agentId?: string
  isDemo: boolean
}

export interface RunEvent {
  id?: number
  type?: string
  ts: string
  stage: Stage
  level: 'info' | 'warn' | 'error'
  outcome?: 'pass' | 'fail'
  message: string
  data?: any
}

export interface RunProgress {
  runId: string
  status: RunStatus
  stage: Stage
  stageLabel: string
  stageProgress: { done: number; total: number; unit: 'docs' | 'chunks' | 'topics' | 'cases' | 'steps' }
  overallPct: number
  elapsedSeconds: number
  etaSeconds: number | null
  currentActivity: string
  queuePosition: number | null
  paused: { reason: 'awaiting_answers' | 'awaiting_approval' | 'blocked' | 'paused' } | null
  liveTally?: { pass: number; fail: number; uncertain: number }
}

export interface SystemStatus {
  lockMode: 'strict' | 'smart'
  llm: {
    busy: boolean
    activeRunId: string | null
    activeRunName: string | null
    stage?: string
    pct?: number
  }
  queue: { runId: string; name: string; position: number }[]
  limits: { maxQueuePerClient: number; maxQueueGlobal: number; evalConcurrency: number }
  health: { db: boolean; llm: boolean; models: { gen: boolean; judge: boolean; embed: boolean } }
}

export interface DocInfo {
  id: string
  filename: string
  type: 'pdf' | 'csv' | 'txt' | 'md' | 'docx' | 'html' | 'json' | 'xlsx'
  warnings?: string[]
  unreadable?: boolean
  pages?: number
  chunks: number
  summary: string
  topics: string[]
}

export interface Question {
  id: string
  text: string
  why: string
  suggestedAnswers?: string[]
}

export interface Topic {
  id: string
  text: string
}

export interface Requirements {
  scope: string
  audience: string
  tone: string
  mustAnswer: Topic[]
  mustRefuse: Topic[]
  toolNeeds: string[]
  assumptions: string[]
}

export interface GroundabilityItem {
  topic: string
  status: 'supported' | 'partial' | 'unsupported'
  score: number
  evidence: { doc: string; snippet: string }[]
  decision: 'keep' | 'moved_to_refuse' | 'dropped'
  note: string
}

export interface GroundabilityReport {
  verdict: 'ok' | 'warn' | 'blocked'
  summary: string
  items: GroundabilityItem[]
}

export interface AgentDefinition {
  id: string
  version: number
  name: string
  systemPrompt: string
  promptSections: Record<string, string>
  model: string
  chunking: { strategy: string; size: number; overlap: number }
  retrieval: {
    topK: number
    mode: 'hybrid' | 'vector' | 'bm25'
    minScore: number
    hybridAlpha: number
    queryRewrite: boolean
  }
  tools: { name: string; justification: string }[]
  rejectedTools: { name: string; reason: string }[]
  outputContract: { schema: object; requireCitations: boolean }
  refusalPolicy: { message: string; topics: string[] }
}

export interface EvalCase {
  id: string
  split: 'dev' | 'holdout'
  category: 'answerable' | 'out_of_scope' | 'edge'
  subtype: string
  question: string
  expected: {
    behavior: 'answer' | 'refuse' | 'clarify_or_assume'
    sources: string[]
    keyFacts: string[]
    evidence: { doc: string; quote: string }[]
    tool?: string
  }
  generationPromptId: string
  coversRequirement?: string[]
}

export interface CaseResult {
  caseId: string
  iteration: number
  answer: string
  refused: boolean
  citations: { source: string; quote: string }[]
  retrieved: { doc: string; chunkId: string; score: number }[]
  toolCalls: { tool: string; args: any; result: any }[]
  scores: {
    grounded: boolean
    correct: boolean
    refusalCorrect: boolean | null
    citationValid: boolean
    keyFactRecall: number
  }
  pass: boolean
  failureCategory?: 'retrieval_miss' | 'prompt_defect' | 'hallucination' | 'wrong_refusal'
  judgeNotes: string
  judgeUncertain: boolean
  oracleProbe?: 'pass' | 'fail' | null
  closedBookProbe?: 'pass' | 'fail' | null
  leaky?: boolean
  scoringMode?: 'llm' | 'deterministic_only'
}

export interface Change {
  target: 'retrieval' | 'prompt' | 'refusal' | 'tools' | 'contract'
  path: string
  before: any
  after: any
  why: string
  addressesCaseIds: string[]
}

export interface Iteration {
  n: number
  status: 'baseline' | 'accepted' | 'reverted'
  scoreBefore: number | null
  scoreAfter: number
  devScore: number
  holdoutScore: number
  byCategory: Record<string, number>
  failureCounts: Record<string, number>
  changes: Change[]
  regressions: string[]
  tokens: number
  latencyMs: number
  note?: string
}

export interface Report {
  runId: string
  markdown: string
  finalScore: number
  ci95: [number, number]
  iterations: Iteration[]
  stillFailing: { caseId: string; category: string; why: string }[]
  judgeCalibration: { accuracy: number; uncertainCases: number }
  budget: { tokens: number; seconds: number; stoppedEarly: boolean; reason?: string }
  tournament?: { candidates: { name: string; score: number }[]; winner: string }
  humanBaseline?: { humanScore: number; factoryScore: number; notes: string }
  suspicionFlags: string[]
  coverage?: {
    topics: { topic: string; cases: number; passRate: number }[]
    refusals: { item: string; cases: number; passRate: number }[]
    docs: { doc: string; cases: number; passRate: number }[]
  }
  ingestionWarnings?: string[]
  nextSteps?: string[]
  runConfig?: object
}

export interface ChatResponse {
  sessionId: string
  answer: string
  refused: boolean
  refusalReason?: string
  citations: { source: string; quote: string }[]
  confidence?: number
  degraded?: boolean
  trace: {
    retrieved: { doc: string; chunkId: string; score: number; text: string }[]
    toolCalls: { tool: string; args: any; result: any }[]
    latencyMs: number
    repaired: boolean
  }
}

export interface Health {
  ok: boolean
  db: boolean
  llm: { reachable: boolean; genModel: string; judgeModel: string; embedModel?: string }
}

export interface ToolInfo {
  name: string
  description: string
  argsSchema: object
}

export interface RunDetail {
  summary: RunSummary
  docs: DocInfo[]
}

export interface RunOptions {
  unattended: boolean
  humanCheckpoint: boolean
  tournament: boolean
  budgetTokens: number
  budgetSeconds: number
  profile?: 'quick' | 'review' | 'full'
}

export interface AnswerPayload {
  answers?: { questionId: string; answer: string }[]
  useDefaults?: boolean
}

export interface Stats {
  totalRuns: number
  completedRuns: number
  activeRuns: number
  agentsProduced: number
  avgFinalScore: number | null
  avgImprovement: number | null
  failureTotals: {
    retrieval_miss: number
    prompt_defect: number
    hallucination: number
    wrong_refusal: number
  }
  scoreTrend: { runId: string; name: string; date: string; baseline: number | null; final: number | null }[]
  active: { runId: string; name: string; currentStage: string; progress: number }[]
}

export const STAGES: Stage[] = [
  'intake',
  'clarify',
  'requirements',
  'groundability',
  'generation',
  'evalgen',
  'baseline',
  'iteration',
  'report',
]

export const STAGE_LABEL: Record<Stage, string> = {
  intake: 'Intake',
  clarify: 'Clarify',
  requirements: 'Requirements',
  groundability: 'Groundability',
  generation: 'Generate',
  evalgen: 'Eval set',
  baseline: 'Baseline',
  iteration: 'Iterations',
  report: 'Report',
}
