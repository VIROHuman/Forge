import { cn } from '@/lib/utils'

export function Marquee({ items, className }: { items: string[]; className?: string }) {
  const row = [...items, ...items]
  return (
    <div className={cn('overflow-hidden border-y border-border/60 py-3', className)}>
      <div className="flex w-max gap-8 animate-marquee motion-reduce:animate-none">
        {row.map((t, i) => (
          <span key={i} className="text-sm tracking-wide text-muted-foreground">
            {t}
          </span>
        ))}
      </div>
    </div>
  )
}
