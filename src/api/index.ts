import { liveApi } from './client'
import type { ForgeApi } from './contract'

export function api(): ForgeApi {
  return liveApi
}

export { isMockMode, apiBase } from './contract'
export type { ForgeApi } from './contract'
export * from './types'
