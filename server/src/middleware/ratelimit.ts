import rateLimit from 'express-rate-limit'
import { config } from '../config.js'
import { sendError } from '../http.js'

export const generalLimiter = rateLimit({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS ?? config.rateLimitWindowMs),
  limit: Number(process.env.RATE_LIMIT_MAX ?? config.rateLimitMax),
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  keyGenerator: (req) => `${req.ip || 'ip'}|${req.clientId || 'anon'}`,
  handler: (_req, res) => {
    res.setHeader('Retry-After', String(Math.ceil(Number(process.env.RATE_LIMIT_WINDOW_MS ?? config.rateLimitWindowMs) / 1000)))
    sendError(res, 429, 'rate_limited', 'Too many requests')
  },
})

export const llmLimiter = rateLimit({
  windowMs: Number(process.env.RATE_LIMIT_LLM_WINDOW_MS ?? config.rateLimitLlmWindowMs),
  limit: Number(process.env.RATE_LIMIT_LLM_MAX ?? config.rateLimitLlmMax),
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  keyGenerator: (req) => `${req.ip || 'ip'}|${req.clientId || 'anon'}|llm`,
  handler: (_req, res) => {
    res.setHeader('Retry-After', String(Math.ceil(Number(process.env.RATE_LIMIT_LLM_WINDOW_MS ?? config.rateLimitLlmWindowMs) / 1000)))
    sendError(res, 429, 'rate_limited', 'Too many model requests')
  },
})
