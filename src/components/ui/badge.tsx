import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

const styles = {
  default: 'bg-muted text-foreground',
  pass: 'bg-emerald-50 text-success dark:bg-emerald-950/40',
  warn: 'bg-amber-50 text-warning dark:bg-amber-950/40',
  fail: 'bg-red-50 text-danger dark:bg-red-950/40',
  info: 'bg-indigo-50 text-primary dark:bg-indigo-950/40',
  outline: 'border border-border text-muted-foreground',
}

export function Badge({
  className,
  tone = 'default',
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof styles }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium',
        styles[tone],
        className,
      )}
      {...props}
    />
  )
}
