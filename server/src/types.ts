import { z } from 'zod'

export const RunStatus = z.enum([
  'queued',
  'running',
  'awaiting_answers',
  'awaiting_approval',
  'blocked',
  'paused',
  'completed',
  'failed',
  'cancelled',
])
export type RunStatus = z.infer<typeof RunStatus>

export const Stage = z.enum([
  'intake',
  'clarify',
  'requirements',
  'groundability',
  'generation',
  'evalgen',
  'baseline',
  'iteration',
  'report',
])
export type Stage = z.infer<typeof Stage>

export const TopicSchema = z.object({ id: z.string(), text: z.string() })
export type Topic = z.infer<typeof TopicSchema>

export const RequirementsSchema = z.object({
  scope: z.string(),
  audience: z.string(),
  tone: z.string(),
  mustAnswer: z.array(TopicSchema),
  mustRefuse: z.array(TopicSchema),
  toolNeeds: z.array(z.string()),
  assumptions: z.array(z.string()),
})
export type Requirements = z.infer<typeof RequirementsSchema>

export const QuestionSchema = z.object({
  id: z.string(),
  text: z.string(),
  why: z.string(),
  suggestedAnswers: z.array(z.string()).optional(),
})
export type Question = z.infer<typeof QuestionSchema>

export const GroundabilityItemSchema = z.object({
  topic: z.string(),
  status: z.enum(['supported', 'partial', 'unsupported']),
  score: z.number(),
  evidence: z.array(z.object({ doc: z.string(), snippet: z.string() })),
  decision: z.enum(['keep', 'moved_to_refuse', 'dropped']),
  note: z.string(),
})
export type GroundabilityItem = z.infer<typeof GroundabilityItemSchema>

export const GroundabilityReportSchema = z.object({
  verdict: z.enum(['ok', 'warn', 'blocked']),
  summary: z.string(),
  items: z.array(GroundabilityItemSchema),
})
export type GroundabilityReport = z.infer<typeof GroundabilityReportSchema>

export const AgentDefinitionSchema = z.object({
  id: z.string(),
  version: z.number(),
  name: z.string(),
  systemPrompt: z.string(),
  promptSections: z.record(z.string(), z.string()),
  model: z.string(),
  chunking: z.object({
    strategy: z.string(),
    size: z.number(),
    overlap: z.number(),
  }),
  retrieval: z.object({
    topK: z.number(),
    mode: z.enum(['hybrid', 'vector', 'bm25']),
    minScore: z.number(),
    hybridAlpha: z.number(),
    queryRewrite: z.boolean(),
  }),
  tools: z.array(z.object({ name: z.string(), justification: z.string() })),
  rejectedTools: z.array(z.object({ name: z.string(), reason: z.string() })),
  outputContract: z.object({
    schema: z.record(z.string(), z.any()),
    requireCitations: z.boolean(),
  }),
  refusalPolicy: z.object({
    message: z.string(),
    topics: z.array(z.string()),
  }),
})
export type AgentDefinition = z.infer<typeof AgentDefinitionSchema>

export const EvalCaseSchema = z.object({
  id: z.string(),
  split: z.enum(['dev', 'holdout']),
  category: z.enum(['answerable', 'out_of_scope', 'edge']),
  subtype: z.string(),
  question: z.string(),
  expected: z.object({
    behavior: z.enum(['answer', 'refuse', 'clarify_or_assume']),
    sources: z.array(z.string()),
    keyFacts: z.array(z.string()),
    evidence: z.array(z.object({ doc: z.string(), quote: z.string() })),
    tool: z.string().optional(),
  }),
  generationPromptId: z.string(),
  coversRequirement: z.array(z.string()).optional(),
})
export type EvalCase = z.infer<typeof EvalCaseSchema>

export const CaseResultSchema = z.object({
  caseId: z.string(),
  iteration: z.number(),
  answer: z.string(),
  refused: z.boolean(),
  citations: z.array(z.object({ source: z.string(), quote: z.string() })),
  retrieved: z.array(z.object({ doc: z.string(), chunkId: z.string(), score: z.number() })),
  toolCalls: z.array(z.object({ tool: z.string(), args: z.any(), result: z.any() })),
  scores: z.object({
    grounded: z.boolean(),
    correct: z.boolean(),
    refusalCorrect: z.boolean().nullable(),
    citationValid: z.boolean(),
    keyFactRecall: z.number(),
  }),
  pass: z.boolean(),
  failureCategory: z.enum(['retrieval_miss', 'prompt_defect', 'hallucination', 'wrong_refusal']).optional(),
  judgeNotes: z.string(),
  judgeUncertain: z.boolean(),
  oracleProbe: z.enum(['pass', 'fail']).nullable().optional(),
  closedBookProbe: z.enum(['pass', 'fail']).nullable().optional(),
  leaky: z.boolean().optional(),
  scoringMode: z.enum(['llm', 'deterministic_only']).optional(),
})
export type CaseResult = z.infer<typeof CaseResultSchema>

export const ChangeSchema = z.object({
  target: z.enum(['retrieval', 'prompt', 'refusal', 'tools', 'contract']),
  path: z.string(),
  before: z.any(),
  after: z.any(),
  why: z.string(),
  addressesCaseIds: z.array(z.string()),
})
export type Change = z.infer<typeof ChangeSchema>

export const IterationSchema = z.object({
  n: z.number(),
  status: z.enum(['baseline', 'accepted', 'reverted']),
  scoreBefore: z.number().nullable(),
  scoreAfter: z.number(),
  devScore: z.number(),
  holdoutScore: z.number(),
  byCategory: z.record(z.string(), z.number()),
  failureCounts: z.record(z.string(), z.number()),
  changes: z.array(ChangeSchema),
  regressions: z.array(z.string()),
  tokens: z.number(),
  latencyMs: z.number(),
  note: z.string().optional(),
})
export type Iteration = z.infer<typeof IterationSchema>

export const ReportSchema = z.object({
  runId: z.string(),
  markdown: z.string(),
  finalScore: z.number(),
  ci95: z.tuple([z.number(), z.number()]),
  iterations: z.array(IterationSchema),
  stillFailing: z.array(z.object({ caseId: z.string(), category: z.string(), why: z.string() })),
  judgeCalibration: z.object({ accuracy: z.number(), uncertainCases: z.number() }),
  budget: z.object({
    tokens: z.number(),
    seconds: z.number(),
    stoppedEarly: z.boolean(),
    reason: z.string().optional(),
  }),
  tournament: z
    .object({
      candidates: z.array(z.object({ name: z.string(), score: z.number() })),
      winner: z.string(),
    })
    .optional(),
  humanBaseline: z
    .object({
      humanScore: z.number(),
      factoryScore: z.number(),
      notes: z.string(),
    })
    .optional(),
  suspicionFlags: z.array(z.string()),
  coverage: z
    .object({
      topics: z.array(z.object({ topic: z.string(), cases: z.number(), passRate: z.number() })),
      refusals: z.array(z.object({ item: z.string(), cases: z.number(), passRate: z.number() })),
      docs: z.array(z.object({ doc: z.string(), cases: z.number(), passRate: z.number() })),
    })
    .optional(),
  ingestionWarnings: z.array(z.string()).optional(),
  nextSteps: z.array(z.string()).optional(),
  runConfig: z.record(z.string(), z.any()).optional(),
})
export type Report = z.infer<typeof ReportSchema>

export const ChatOutputSchema = z.object({
  answer: z.string(),
  refused: z.boolean(),
  refusalReason: z.string().optional(),
  citations: z.array(z.object({ source: z.string(), quote: z.string() })).default([]),
  confidence: z.number().optional(),
  tool: z.string().optional(),
  args: z.record(z.string(), z.any()).optional(),
})
export type ChatOutput = z.infer<typeof ChatOutputSchema>

export const RunOptionsSchema = z.object({
  unattended: z.boolean().default(false),
  humanCheckpoint: z.boolean().default(false),
  tournament: z.boolean().default(true),
  budgetTokens: z.number().default(120000),
  budgetSeconds: z.number().default(900),
  profile: z.enum(['quick', 'review', 'full']).default('review'),
})
export type RunOptions = z.infer<typeof RunOptionsSchema>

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
  type?: 'log' | 'run_status' | 'stage_started' | 'stage_progress' | 'stage_completed' | 'queue_updated' | 'lock_changed'
  ts: string
  stage: Stage
  level: 'info' | 'warn' | 'error'
  outcome?: 'pass' | 'fail'
  message: string
  data?: unknown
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

export interface RunCheckpoint {
  ingestDone?: boolean
  questionsDone?: boolean
  requirementsDone?: boolean
  groundabilityDone?: boolean
  narrowed?: boolean
  generationDone?: boolean
  evalgenDone?: boolean
  tournamentDone?: boolean
  baselineDone?: boolean
  iterationN?: number
  reportDone?: boolean
  scored: string[]
  approved?: boolean
}

export interface DocInfo {
  id: string
  filename: string
  type: 'pdf' | 'csv' | 'txt' | 'md' | 'docx' | 'html' | 'json' | 'xlsx'
  pages?: number
  chunks: number
  summary: string
  topics: string[]
  warnings?: string[]
  unreadable?: boolean
  language?: string
}

export interface DocProfile extends DocInfo {
  headings: string[]
  entities: string[]
  columns?: string[]
  rowCount?: number
  sampleRows?: Record<string, string>[]
  text: string
}

export interface Chunk {
  id: string
  runId: string
  docId: string
  filename: string
  text: string
  index: number
  embedding: number[]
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
    toolCalls: { tool: string; args: unknown; result: unknown }[]
    latencyMs: number
    repaired: boolean
  }
}
