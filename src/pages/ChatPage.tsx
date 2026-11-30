import { api } from '@/api'
import { ChatPanel } from '@/components/chat/ChatPanel'
import { ErrorState } from '@/components/status/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'

export function ChatPage() {
  const [params] = useSearchParams()
  const agents = useQuery({ queryKey: ['agents'], queryFn: () => api().listAgents() })
  if (agents.isLoading) return <Skeleton className="h-96" />
  if (agents.isError) return <ErrorState message="Could not load agents." onRetry={() => agents.refetch()} />
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Chat</h1>
        <p className="text-sm text-muted-foreground">Talk to a produced agent. Citations and refusals are part of the contract, not extras.</p>
      </div>
      <ChatPanel agents={agents.data ?? []} initialAgentId={params.get('agent') ?? undefined} />
    </div>
  )
}
