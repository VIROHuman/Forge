import { Router } from 'express'
import { TOOL_DEFS } from '../tools/registry.js'

export const toolsRouter = Router()
toolsRouter.get('/tools', (_req, res) => {
  res.json(TOOL_DEFS)
})
