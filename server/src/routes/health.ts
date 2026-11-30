import { Router } from 'express'
import { config } from '../config.js'
import { pingDb } from '../db/pg.js'
import { pingLlm } from '../llm/client.js'

export const healthRouter = Router()

healthRouter.get('/health', async (_req, res) => {
  const db = await pingDb()
  const reachable = await pingLlm()
  res.json({
    ok: db && reachable,
    db,
    llm: {
      reachable,
      genModel: config.genModelChain,
      judgeModel: config.judgeModelChain,
      embedModel: config.embedModelChain,
    },
  })
})
