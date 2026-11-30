import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

export function GradientText({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        'bg-gradient-to-r from-indigo-400 via-violet-400 to-cyan-300 bg-clip-text text-transparent',
        className,
      )}
    >
      {children}
    </span>
  )
}
