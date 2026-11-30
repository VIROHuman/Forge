import { cn } from '@/lib/utils'
import type { TextareaHTMLAttributes } from 'react'

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'flex min-h-[140px] w-full rounded-md border border-border bg-card px-3 py-2 text-sm outline-none ring-ring placeholder:text-muted-foreground focus-visible:ring-2',
        className,
      )}
      {...props}
    />
  )
}
