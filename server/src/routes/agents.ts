import { Router } from 'express'
import multer from 'multer'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { findAgent, listAgents, putSession, canReadRun } from '../db/store.js'
import { sendError } from '../http.js'
import { runAgent } from '../runner/agentRunner.js'
import { AgentDefinitionSchema } from '../types.js'
import { id } from '../util/text.js'
import { ingestAdhoc } from '../runner/adhoc.js'
import { config } from '../config.js'
import { validateUpload, safeStoredName } from '../security/upload.js'
import { llmLimiter } from '../middleware/ratelimit.js'
import { rejectIfModelBusy } from '../lock.js'
import { schedulerMeta } from '../llm/scheduler.js'

export const agentsRouter = Router()
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: config.maxFilesPerRun },
})

agentsRouter.get('/agents', (req, res) => {
  const all = listAgents()
  const filtered = all.filter((a) => {
    const hit = findAgent(a.id)
    return hit ? canReadRun(hit.run, req.clientId, req.isAdmin) : false
  })
  res.json(filtered)
})

agentsRouter.get('/agents/:id', (req, res) => {
  const hit = findAgent(req.params.id)
  if (!hit || !canReadRun(hit.run, req.clientId, req.isAdmin)) return sendError(res, 404, 'not_found', 'Agent not found')
  res.json(hit.agent)
})

agentsRouter.post('/agents/:id/chat', llmLimiter, async (req, res) => {
  if (rejectIfModelBusy(res)) return
  const hit = findAgent(req.params.id)
  if (!hit || !canReadRun(hit.run, req.clientId, req.isAdmin)) return sendError(res, 404, 'not_found', 'Agent not found')
  const message = String(req.body.message ?? '')
  if (message.length > 2000) return sendError(res, 400, 'message_too_long', 'Message must be at most 2000 characters')
  const sessionId = String(req.body.sessionId ?? id('sess'))
  const sess = putSession(sessionId, hit.agent.id)
  if (sess.messages.length > 40) sess.messages.splice(0, sess.messages.length - 40)
  const docsDir = path.join(process.cwd(), 'artifacts', hit.run.summary.id, 'docs')
  try {
    const { runWithLlmContext } = await import('../llm/scheduler.js')
    const out = await runWithLlmContext({ lane: 'interactive' }, () =>
      runAgent({
        agent: hit.agent,
        message,
        chunks: hit.run.chunks,
        docsDir,
        sessionId,
        runId: hit.run.summary.id,
      }),
    )
    if (config.lockMode === 'smart' && schedulerMeta().busy) out.degraded = true
    res.json(out)
  } catch (e) {
    sendError(res, 500, 'chat_failed', 'Chat failed')
  }
})

agentsRouter.post('/chat/adhoc', llmLimiter, upload.fields([{ name: 'definition', maxCount: 1 }, { name: 'files[]' }]), async (req, res) => {
  if (rejectIfModelBusy(res)) return
  try {
    const message = String(req.body.message ?? '')
    if (message.length > 2000) return sendError(res, 400, 'message_too_long', 'Message must be at most 2000 characters')
    const files = req.files as Record<string, Express.Multer.File[]>
    const defFile = files?.definition?.[0]
    if (!defFile) return sendError(res, 400, 'no_definition', 'definition JSON required')
    const agent = AgentDefinitionSchema.parse(JSON.parse(defFile.buffer.toString('utf8')))
    const extras = files?.['files[]'] ?? []
    for (const f of extras) validateUpload(f)
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-adhoc-'))
    for (const f of extras) fs.writeFileSync(path.join(tmp, safeStoredName(f.originalname)), f.buffer)
    const chunks = extras.length ? await ingestAdhoc(tmp) : []
    const out = await runAgent({
      agent,
      message,
      chunks,
      docsDir: tmp,
      sessionId: id('adhoc'),
    })
    res.json(out)
    fs.rmSync(tmp, { recursive: true, force: true })
  } catch (e) {
    sendError(res, 400, 'adhoc_failed', e instanceof Error ? e.message : 'failed')
  }
})
