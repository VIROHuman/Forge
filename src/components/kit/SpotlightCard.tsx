import { cn } from '@/lib/utils'
import { prefersReducedMotion } from '@/lib/motion'
import type { HTMLAttributes, MouseEvent } from 'react'
import { useRef, useState } from 'react'

export function SpotlightCard({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x: 50, y: 50 })
  const reduce = prefersReducedMotion()

  function onMove(e: MouseEvent) {
    if (reduce || !ref.current) return
    const r = ref.current.getBoundingClientRect()
    setPos({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 })
  }

  return (
    <div
      ref={ref}
      onMouseMove={onMove}
      className={cn(
        'group relative overflow-hidden rounded-[18px] border border-white/10 bg-card/70 shadow-[0_0_0_1px_rgba(255,255,255,0.03)] transition-transform duration-300 hover:-translate-y-0.5',
        className,
      )}
      {...props}
    >
      {!reduce ? (
        <div
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={{
            background: `radial-gradient(420px circle at ${pos.x}% ${pos.y}%, rgba(129,140,248,0.16), transparent 40%)`,
          }}
        />
      ) : null}
      <div className="relative">{children}</div>
    </div>
  )
}
