import { api } from '@/api'
import { Kbd } from '@/components/kit/Kbd'
import { useTheme } from '@/hooks/useTheme'
import { Command } from 'cmdk'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'

export function CommandPalette() {
  const [open, setOpen] = useState(false)
  const nav = useNavigate()
  const { toggle } = useTheme()
  const runs = useQuery({ queryKey: ['runs'], queryFn: () => api().listRuns(), enabled: open })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((v) => !v)
      }
    }
    const openEvt = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('forge-cmdk', openEvt)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('forge-cmdk', openEvt)
    }
  }, [])

  function go(path: string) {
    setOpen(false)
    nav(path)
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[15vh] backdrop-blur-sm" onClick={() => setOpen(false)}>
      <Command
        data-testid="command-palette"
        className="w-full max-w-lg overflow-hidden rounded-[18px] border border-white/10 bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Command.Input placeholder="Jump to a run, page, or action…" className="h-11 w-full bg-transparent text-sm outline-none" />
          <Kbd>esc</Kbd>
        </div>
        <Command.List className="max-h-80 overflow-auto p-2">
          <Command.Empty className="px-2 py-6 text-sm text-muted-foreground">No matches.</Command.Empty>
          <Command.Group heading="Go">
            <Command.Item onSelect={() => go('/app')}>Dashboard</Command.Item>
            <Command.Item onSelect={() => go('/app/new')}>New run</Command.Item>
            <Command.Item onSelect={() => go('/app/runs')}>Runs</Command.Item>
            <Command.Item onSelect={() => go('/app/chat')}>Chat</Command.Item>
            <Command.Item onSelect={() => go('/app/demos')}>Demos</Command.Item>
            <Command.Item onSelect={() => go('/app/tools')}>Tools</Command.Item>
            <Command.Item onSelect={() => go('/app/settings')}>Settings</Command.Item>
          </Command.Group>
          <Command.Group heading="Actions">
            <Command.Item onSelect={() => { toggle(); setOpen(false) }}>Toggle theme</Command.Item>
            <Command.Item onSelect={() => go('/app/new')}>Forge a new agent</Command.Item>
          </Command.Group>
          <Command.Group heading="Runs">
            {(runs.data ?? []).slice(0, 12).map((r) => (
              <Command.Item key={r.id} onSelect={() => go(`/app/runs/${r.id}`)}>
                {r.name}
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command>
    </div>
  )
}
