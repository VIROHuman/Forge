import type { Request, Response } from 'express'
import { canReadRun, maybeRun, type RunRecord } from './db/store.js'
import { sendError } from './http.js'

export function loadVisibleRun(req: Request, res: Response, mutate = false): RunRecord | undefined {
  const rec = maybeRun(req.params.id)
  if (!rec || !canReadRun(rec, req.clientId, req.isAdmin)) {
    sendError(res, 404, 'not_found', 'Run not found')
    return
  }
  if (mutate && rec.summary.isDemo && !req.isAdmin) {
    sendError(res, 403, 'demo_readonly', 'Demo runs are read-only')
    return
  }
  return rec
}
