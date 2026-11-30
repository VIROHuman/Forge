import type { NextFunction, Request, Response } from 'express'
import { config } from '../config.js'
import { sendError } from '../http.js'
import { logError } from '../log.js'

export function errorMiddleware(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof SyntaxError) {
    return sendError(res, 400, 'bad_json', 'Malformed JSON')
  }
  const e = err as { status?: number; code?: string; message?: string; stack?: string }
  logError(`[${req.requestId ?? '-'}] ${req.method} ${req.path}`, {
    message: e?.message,
    stack: config.nodeEnv === 'production' ? undefined : e?.stack,
  })
  if (res.headersSent) return
  const status = e?.status && e.status >= 400 && e.status < 600 ? e.status : 500
  const message = config.nodeEnv === 'production' && status >= 500 ? 'Internal error' : e?.message || 'Request failed'
  sendError(res, status, e?.code || (status === 400 ? 'bad_request' : 'internal'), message)
}
