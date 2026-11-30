import { Button } from '@/components/ui/button'
import type { ReactNode } from 'react'

export function EmptyState({
  title,
  body,
  actionLabel,
  onAction,
  testId,
}: {
  title: string
  body: string
  actionLabel?: string
  onAction?: () => void
  testId?: string
}) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-border p-8" data-testid={testId ?? 'empty-state'}>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="max-w-lg text-sm text-muted-foreground">{body}</p>
      {actionLabel && onAction ? (
        <Button className="mt-2" onClick={onAction} data-testid="empty-cta">
          {actionLabel}
        </Button>
      ) : null}
    </div>
  )
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string
  onRetry?: () => void
  icon?: ReactNode
}) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-900 dark:bg-red-950/30" data-testid="error-state">
      <p className="text-sm text-danger">{message}</p>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry} data-testid="error-retry">
          Retry
        </Button>
      ) : null}
    </div>
  )
}
