import type { Response } from 'express'

export function sendError(res: Response, status: number, code: string, message: string, extra?: { retryAfter?: number }) {
  if (extra?.retryAfter) res.setHeader('Retry-After', String(extra.retryAfter))
  res.status(status).json({ error: { code, message } })
}
