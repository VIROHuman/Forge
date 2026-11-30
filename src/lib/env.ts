import { z } from 'zod'

const schema = z.object({
  VITE_API_URL: z.string().optional(),
  VITE_APP_NAME: z.string().optional(),
})

export type ClientEnv = {
  apiUrl: string
  useMock: boolean
  appName: string
}

function parse(): ClientEnv {
  const raw = schema.parse({
    VITE_API_URL: import.meta.env.VITE_API_URL,
    VITE_APP_NAME: import.meta.env.VITE_APP_NAME,
  })
  const storedUrl = (() => {
    try {
      const stored = localStorage.getItem('forgeai.settings')
      if (stored) {
        const p = JSON.parse(stored) as { apiUrl?: string }
        if (p.apiUrl) return p.apiUrl.replace(/\/$/, '')
      }
    } catch {
      /* ignore */
    }
    return undefined
  })()
  const apiUrl = (storedUrl || raw.VITE_API_URL || '').replace(/\/$/, '')
  if (!apiUrl) {
    throw new Error('VITE_API_URL is required.')
  }
  return {
    apiUrl,
    useMock: false,
    appName: raw.VITE_APP_NAME || 'ForgeAI',
  }
}

let cached: ClientEnv | null = null
export function env(): ClientEnv {
  if (!cached) cached = parse()
  return cached
}

export function envError(): string | null {
  try {
    parse()
    return null
  } catch (e) {
    return e instanceof Error ? e.message : 'Invalid environment'
  }
}
