import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { config, ensureDir } from './config.js'
import { identityMiddleware } from './middleware/identity.js'
import { errorMiddleware } from './middleware/errors.js'
import { generalLimiter } from './middleware/ratelimit.js'
import { agentsRouter } from './routes/agents.js'
import { healthRouter } from './routes/health.js'
import { runsRouter } from './routes/runs.js'
import { statsRouter } from './routes/stats.js'
import { toolsRouter } from './routes/tools.js'
import { systemRouter } from './routes/system.js'
import { sendError } from './http.js'

export function createApp(_opts?: { seed?: boolean }) {
  ensureDir(config.artifactsDir)

  const app = express()
  app.disable('x-powered-by')
  if (config.trustProxy) app.set('trust proxy', 1)

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  )

  app.use((req, res, next) => {
    const origin = req.headers.origin
    if (origin && !config.frontendOrigins.includes(origin)) {
      return sendError(res, 403, 'cors', 'Origin not allowed')
    }
    next()
  })

  app.use(
    cors({
      origin: config.frontendOrigins,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-Client-Id', 'X-API-Key', 'X-Request-Id', 'Idempotency-Key', 'Last-Event-ID'],
      exposedHeaders: ['Retry-After', 'Location'],
      maxAge: 600,
    }),
  )

  app.use(express.json({ limit: '100kb' }))
  app.use(identityMiddleware)
  app.use('/api', generalLimiter)
  app.use('/api', healthRouter)
  app.use('/api', systemRouter)
  app.use('/api', toolsRouter)
  app.use('/api', statsRouter)
  app.use('/api', runsRouter)
  app.use('/api', agentsRouter)
  app.use(errorMiddleware)
  return app
}
