import { useEffect, useRef, useState } from 'react'
import { api, type RunEvent } from '@/api'
import { notify } from '@/lib/notify'

export function useRunEvents(runId: string | undefined) {
  const [events, setEvents] = useState<RunEvent[]>([])
  const [paused, setPaused] = useState(false)
  const [connected, setConnected] = useState(false)
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const buffer = useRef<RunEvent[]>([])
  const warned = useRef(false)

  useEffect(() => {
    if (!runId) return
    setEvents([])
    buffer.current = []
    warned.current = false
    let es: EventSource | undefined
    let retry: number | undefined

    const push = (e: RunEvent) => {
      if (pausedRef.current) {
        buffer.current.push(e)
        return
      }
      setEvents((prev) => [...prev, e])
    }

    let lastId = 0
    const connectLive = () => {
      const url = `${api().eventsUrl(runId)}${lastId ? `&lastEventId=${lastId}` : ''}`
      es = new EventSource(url)
      es.onopen = () => {
        setConnected(true)
        warned.current = false
      }
      const onData = (msg: MessageEvent) => {
        try {
          const ev = JSON.parse(msg.data) as RunEvent
          if (ev.id) lastId = ev.id
          push(ev)
        } catch {
          /* ignore malformed */
        }
      }
      es.onmessage = onData
      es.addEventListener('log', onData)
      es.addEventListener('run_status', onData)
      es.addEventListener('stage_progress', onData)
      es.addEventListener('stage_started', onData)
      es.addEventListener('stage_completed', onData)
      es.onerror = () => {
        setConnected(false)
        es?.close()
        if (!warned.current) {
          warned.current = true
          notify.warning('Reconnecting… Runs continue in the background.')
        }
        retry = window.setTimeout(connectLive, 2000)
      }
    }

    connectLive()

    return () => {
      es?.close()
      if (retry) clearTimeout(retry)
    }
  }, [runId])

  useEffect(() => {
    if (!paused && buffer.current.length) {
      const extra = buffer.current
      buffer.current = []
      setEvents((prev) => [...prev, ...extra])
    }
  }, [paused])

  return { events, paused, setPaused, connected }
}
