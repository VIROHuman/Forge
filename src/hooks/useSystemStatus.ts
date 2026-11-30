import { api } from '@/api'
import { useQuery } from '@tanstack/react-query'

export function useSystemStatus() {
  return useQuery({
    queryKey: ['system-status'],
    queryFn: () => api().getSystemStatus(),
    refetchInterval: 3000,
  })
}

export function lockTooltip(status: ReturnType<typeof useSystemStatus>['data']) {
  if (!status?.llm.busy || !status.llm.activeRunName) return null
  const pct = status.llm.pct != null ? `${Math.round(status.llm.pct)}%` : ''
  return `Model is busy running '${status.llm.activeRunName}' (${status.llm.stage ?? ''} · ${pct})`
}
