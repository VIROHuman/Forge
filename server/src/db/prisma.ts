import { PrismaClient } from '@prisma/client'
import { config } from '../config.js'

function neonUrl(raw: string) {
  const u = new URL(raw)
  u.searchParams.delete('channel_binding')
  if (!u.searchParams.has('sslmode')) u.searchParams.set('sslmode', 'require')
  return u.toString()
}

export const prisma = config.databaseUrl
  ? new PrismaClient({ datasources: { db: { url: neonUrl(config.databaseUrl) } } })
  : null
