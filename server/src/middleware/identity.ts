import type { NextFunction, Request, Response } from 'express'
import crypto from 'node:crypto'
import { config } from '../config.js'
import { sendError } from '../http.js'

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const NANO = /^[A-Za-z0-9_-]{21,}$/

function timingEqual(a: string, b: string) {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return crypto.timingSafeEqual(ba, bb)
}

export function identityMiddleware(req: Request, res: Response, next: NextFunction) {
  req.requestId = (req.header('x-request-id') || crypto.randomUUID()).slice(0, 64)
  res.setHeader('x-request-id', req.requestId)
  res.setHeader('Cache-Control', 'no-store')

  const apiKey = req.header('x-api-key')
  req.isAdmin = Boolean(config.apiKey && apiKey && timingEqual(apiKey, config.apiKey))
  if (config.apiKey && apiKey && !req.isAdmin) {
    return sendError(res, 401, 'bad_api_key', 'Invalid API key')
  }

  const raw = String(req.header('x-client-id') || req.query.clientId || '').trim()
  if (raw && (UUID.test(raw) || NANO.test(raw))) req.clientId = raw
  else req.clientId = ''
  next()
}
