import { prefersReducedMotion } from '@/lib/motion'
import { useEffect, useState } from 'react'

export function CountUp({ value, digits = 0 }: { value: number; digits?: number }) {
  const [n, setN] = useState(prefersReducedMotion() ? value : 0)
  useEffect(() => {
    if (prefersReducedMotion()) {
      setN(value)
      return
    }
    const start = performance.now()
    const from = 0
    const dur = 700
    let raf = 0
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur)
      const eased = 1 - Math.pow(1 - p, 3)
      setN(from + (value - from) * eased)
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <>{n.toFixed(digits)}</>
}
