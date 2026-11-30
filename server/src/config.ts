import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { z } from 'zod'
import { formatChain, parseLlmModelsJson, parseModelList, type ModelRef } from './llm/modelRef.js'

const here = path.dirname(fileURLToPath(import.meta.url))
export const SERVER_ROOT = path.resolve(here, '..')
export const REPO_ROOT = path.resolve(SERVER_ROOT, '..')

dotenv.config({ path: path.join(SERVER_ROOT, '.env') })
dotenv.config({ path: path.join(REPO_ROOT, '.env') })

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  DATABASE_URL: z.string().optional().default(''),
  LLM_BASE_URL: z.string().min(1).default('https://generativelanguage.googleapis.com/v1beta'),
  LLM_API_KEY: z.string().optional().default(''),
  GEN_MODEL: z.string().min(1).default('gemini-3.1-flash-lite'),
  JUDGE_MODEL: z.string().min(1).default('gemini-3.1-flash-lite'),
  EMBED_MODEL: z.string().min(1).default('gemini-embedding-2'),
  LLM_MODELS: z.string().optional().default(''),
  DEEPSEEK_API_KEY: z.string().optional().default(''),
  DEEPSEEK_BASE_URL: z.string().min(1).default('https://api.deepseek.com'),
  FRONTEND_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  RATE_LIMIT_LLM_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_LLM_MAX: z.coerce.number().int().positive().default(8),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(20),
  MAX_FILES_PER_RUN: z.coerce.number().int().positive().default(12),
  MAX_CONCURRENT_RUNS: z.coerce.number().int().positive().default(4),
  LOCK_MODE: z.enum(['strict', 'smart']).default('strict'),
  LLM_CONCURRENCY: z.coerce.number().int().positive().default(1),
  LLM_CALL_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  MAX_QUEUE_PER_CLIENT: z.coerce.number().int().positive().default(3),
  MAX_QUEUE_GLOBAL: z.coerce.number().int().positive().default(10),
  EVAL_CONCURRENCY: z.coerce.number().int().positive().default(1),
  DATABASE_URL_DIRECT: z.string().optional().default(''),
  MAX_BUDGET_TOKENS: z.coerce.number().int().positive().default(250_000),
  MAX_BUDGET_SECONDS: z.coerce.number().int().positive().default(1800),
  TRUST_PROXY: z.string().optional().default('false'),
  API_KEY: z.string().optional().default(''),
  VITEST: z.string().optional(),
  ARTIFACTS_DIR: z.string().default('artifacts'),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  MAX_SSE_PER_CLIENT: z.coerce.number().int().positive().default(4),
})

function loadEnv() {
  const parsed = EnvSchema.safeParse(process.env)
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
    console.error('Invalid environment. Fix these variables (values not shown):\n' + missing.map((m) => ` - ${m}`).join('\n'))
    process.exit(1)
  }
  const e = parsed.data
  if (e.NODE_ENV === 'production') {
    const origins = e.FRONTEND_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
    if (!origins.length || origins.includes('*')) {
      console.error('FRONTEND_ORIGIN must be an explicit comma-separated allow-list in production (not *).')
      process.exit(1)
    }
  }
  return e
}

const env = loadEnv()

const fromJson = parseLlmModelsJson(env.LLM_MODELS)
const genModels: ModelRef[] = fromJson?.gen ?? parseModelList(env.GEN_MODEL, 'gemini-3.1-flash-lite')
const judgeModels: ModelRef[] = fromJson?.judge ?? parseModelList(env.JUDGE_MODEL, 'gemini-3.1-flash-lite')
const embedModels: ModelRef[] = fromJson?.embed ?? parseModelList(env.EMBED_MODEL, 'gemini-embedding-2')

export const config = {
  nodeEnv: env.NODE_ENV,
  port: env.PORT,
  frontendOrigins: env.FRONTEND_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
  databaseUrl: env.DATABASE_URL,
  llmBaseUrl: env.LLM_BASE_URL.replace(/\/$/, ''),
  llmApiKey: env.LLM_API_KEY,
  deepseekApiKey: env.DEEPSEEK_API_KEY,
  deepseekBaseUrl: env.DEEPSEEK_BASE_URL.replace(/\/$/, ''),
  genModels,
  judgeModels,
  embedModels,
  genModel: genModels[0]?.label ?? env.GEN_MODEL,
  judgeModel: judgeModels[0]?.label ?? env.JUDGE_MODEL,
  embedModel: embedModels[0]?.label ?? env.EMBED_MODEL,
  genModelChain: formatChain(genModels),
  judgeModelChain: formatChain(judgeModels),
  embedModelChain: formatChain(embedModels),
  llmMock: false,
  artifactsDir: path.resolve(SERVER_ROOT, env.ARTIFACTS_DIR),
  promptsDir: path.join(SERVER_ROOT, 'prompts'),
  demosDir: path.join(SERVER_ROOT, 'demos'),
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS ?? env.RATE_LIMIT_WINDOW_MS),
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX ?? env.RATE_LIMIT_MAX),
  rateLimitLlmWindowMs: Number(process.env.RATE_LIMIT_LLM_WINDOW_MS ?? env.RATE_LIMIT_LLM_WINDOW_MS),
  rateLimitLlmMax: Number(process.env.RATE_LIMIT_LLM_MAX ?? env.RATE_LIMIT_LLM_MAX),
  maxUploadMb: env.MAX_UPLOAD_MB,
  maxFilesPerRun: env.MAX_FILES_PER_RUN,
  maxConcurrentRuns: env.MAX_CONCURRENT_RUNS,
  lockMode: env.LOCK_MODE,
  llmConcurrency: env.LLM_CONCURRENCY,
  llmCallTimeoutMs: env.LLM_CALL_TIMEOUT_MS,
  maxQueuePerClient: env.MAX_QUEUE_PER_CLIENT,
  maxQueueGlobal: env.MAX_QUEUE_GLOBAL,
  evalConcurrency: env.EVAL_CONCURRENCY,
  databaseUrlDirect: env.DATABASE_URL_DIRECT,
  maxBudgetTokens: env.MAX_BUDGET_TOKENS,
  maxBudgetSeconds: env.MAX_BUDGET_SECONDS,
  trustProxy: env.TRUST_PROXY === 'true' || env.TRUST_PROXY === '1',
  apiKey: env.API_KEY,
  requestTimeoutMs: env.REQUEST_TIMEOUT_MS,
  maxSsePerClient: env.MAX_SSE_PER_CLIENT,
}

export const LIMITS = {
  maxQuestions: 5,
  maxIterations: 3,
  holdoutDropTolerance: 0.04,
  minIterationGain: 0.01,
  judgeCalWarnBelow: 0.7,
  groundabilityBlockRatio: 0.5,
  retrievalScoreThreshold: 0.22,
  lexicalOverlapThreshold: 0.12,
  evalMinCases: 20,
  evalAnswerableMin: 0.55,
  evalOosMin: 0.2,
  evalEdgeMin: 0.15,
  ngramCopyMax: 0.4,
} as const

export type RunProfile = 'quick' | 'review' | 'full'

export function evalMinFor(profile: RunProfile = 'review') {
  if (profile === 'quick') return 10
  if (profile === 'full') return 24
  return 22
}

export function maxItersFor(profile: RunProfile = 'review') {
  if (profile === 'quick') return 1
  return LIMITS.maxIterations
}

export function ingestCaps(profile: RunProfile = 'review') {
  if (profile === 'quick') {
    return { maxPdfPages: 20, maxChunksPerDoc: 40, maxChunksPerRun: 160, maxCharsPerDoc: 80_000, candidatePool: 16 }
  }
  if (profile === 'full') {
    return { maxPdfPages: 60, maxChunksPerDoc: 120, maxChunksPerRun: 600, maxCharsPerDoc: 240_000, candidatePool: 32 }
  }
  return { maxPdfPages: 40, maxChunksPerDoc: 80, maxChunksPerRun: 400, maxCharsPerDoc: 160_000, candidatePool: 24 }
}

export function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true })
}
