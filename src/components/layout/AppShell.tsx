import { api } from '@/api'
import { CommandPalette } from '@/components/layout/CommandPalette'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/kit/Kbd'
import { Tooltip, TooltipProvider } from '@/components/ui/tooltip'
import { useTheme } from '@/hooks/useTheme'
import { lockTooltip, useSystemStatus } from '@/hooks/useSystemStatus'
import { notify } from '@/lib/notify'
import { useQuery } from '@tanstack/react-query'
import {
  FlaskConical,
  LayoutDashboard,
  MessageSquare,
  Moon,
  PanelLeft,
  Plus,
  Settings,
  Sun,
  Wrench,
  List,
  Activity,
} from 'lucide-react'
import { useEffect, useRef, useState, type ComponentType } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'

const nav: { to: string; label: string; icon: ComponentType<{ className?: string }>; testId: string; end?: boolean; lockable?: boolean }[] = [
  { to: '/app', label: 'Dashboard', icon: LayoutDashboard, testId: 'nav-home', end: true },
  { to: '/app/new', label: 'New run', icon: Plus, testId: 'nav-new', lockable: true },
  { to: '/app/runs', label: 'Runs', icon: List, testId: 'nav-runs' },
  { to: '/app/chat', label: 'Agents / Chat', icon: MessageSquare, testId: 'nav-chat' },
  { to: '/app/demos', label: 'Demos', icon: FlaskConical, testId: 'nav-demos' },
  { to: '/app/tools', label: 'Tools', icon: Wrench, testId: 'nav-tools' },
  { to: '/app/settings', label: 'Settings', icon: Settings, testId: 'nav-settings' },
]

export function AppShell() {
  const { theme, toggle } = useTheme()
  const [collapsed, setCollapsed] = useState(false)
  const [mobile, setMobile] = useState(false)
  const [activeOpen, setActiveOpen] = useState(false)
  const loc = useLocation()
  const navTo = useNavigate()
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => api().getHealth(),
    refetchInterval: 15000,
  })
  const stats = useQuery({
    queryKey: ['stats'],
    queryFn: () => api().getStats(),
    refetchInterval: 4000,
  })
  const sys = useSystemStatus()
  const lockHint = lockTooltip(sys.data)
  const llm = health.data?.llm
  const online = Boolean(health.data?.db && llm?.reachable)
  const warnedHealth = useRef(false)
  useEffect(() => {
    if (health.isError) {
      if (!warnedHealth.current) {
        warnedHealth.current = true
        notify.error(health.error, 'Could not reach the API', 'health-api')
      }
      return
    }
    if (health.data && !health.data.db && !warnedHealth.current) {
      warnedHealth.current = true
      notify.error('Database is offline. Check DATABASE_URL / Neon.', undefined, 'health-db')
      return
    }
    if (health.data && llm && !llm.reachable && !warnedHealth.current) {
      warnedHealth.current = true
      notify.error('Gemini is unreachable. Check LLM_API_KEY and model names.', undefined, 'health-llm')
      return
    }
    if (health.data?.db && llm?.reachable) warnedHealth.current = false
  }, [health.data?.db, health.isError, health.error, llm?.reachable])
  const crumbs = loc.pathname.replace(/^\//, '').split('/').filter(Boolean)

  const sidebar = (
    <nav className="flex flex-1 flex-col gap-0.5 px-2">
      {nav.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          data-testid={item.testId}
          onClick={() => setMobile(false)}
          className={({ isActive }) =>
            `relative flex items-center gap-2 rounded-xl px-2 py-2 text-sm ${isActive ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/70'}`
          }
        >
          {({ isActive }) => (
            <>
              {isActive ? <span className="absolute left-0 top-1.5 h-6 w-0.5 rounded-full bg-gradient-to-b from-indigo-400 to-cyan-300" /> : null}
              <item.icon className="h-4 w-4" />
              {!collapsed ? (item.lockable && lockHint ? 'Add to queue' : item.label) : null}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )

  return (
    <TooltipProvider>
      <CommandPalette />
      <div className="flex min-h-svh">
        <aside
          className={`sticky top-0 hidden h-svh shrink-0 flex-col border-r border-border/80 bg-card/70 backdrop-blur-xl md:flex ${collapsed ? 'w-[68px]' : 'w-56'}`}
        >
          <div className="flex items-center justify-between px-3 py-4">
            {!collapsed ? (
              <Link to="/" className="text-sm font-semibold tracking-tight">
                ForgeAI
              </Link>
            ) : (
              <span className="px-2 text-xs font-semibold">F</span>
            )}
            <Button variant="ghost" size="icon" onClick={() => setCollapsed((c) => !c)} aria-label="Collapse sidebar">
              <PanelLeft className="h-4 w-4" />
            </Button>
          </div>
          {sidebar}
        </aside>

        {mobile ? (
          <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={() => setMobile(false)}>
            <div className="absolute bottom-0 left-0 right-0 rounded-t-[20px] border-t border-border bg-card p-4" onClick={(e) => e.stopPropagation()}>
              {sidebar}
            </div>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          {sys.data?.llm.busy ? (
            <div className="h-0.5 w-full bg-muted">
              <div className="h-0.5 bg-indigo-400 transition-all" style={{ width: `${sys.data.llm.pct ?? 8}%` }} />
            </div>
          ) : null}
          <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border/70 bg-background/70 px-4 py-3 backdrop-blur-xl md:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobile(true)} aria-label="Open menu">
                <PanelLeft className="h-4 w-4" />
              </Button>
              <div className="truncate text-xs text-muted-foreground" data-testid="breadcrumbs">
                {crumbs.map((c, i) => (
                  <span key={c + i}>
                    {i > 0 ? ' / ' : ''}
                    {c}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="hidden items-center gap-2 rounded-xl border border-border/80 px-2 py-1 text-xs text-muted-foreground md:flex"
                onClick={() => window.dispatchEvent(new Event('forge-cmdk'))}
              >
                Search <Kbd>⌘K</Kbd>
              </button>
              <div className="relative">
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid="active-runs"
                  onClick={() => setActiveOpen((v) => !v)}
                >
                  <Activity className="h-4 w-4" />
                  {stats.data?.activeRuns ?? 0}
                </Button>
                {activeOpen ? (
                  <div className="absolute right-0 top-10 z-40 w-72 rounded-[16px] border border-border bg-card p-3 shadow-xl">
                    <p className="text-xs font-medium">Running now</p>
                    {(stats.data?.active ?? []).length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">No active runs.</p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {stats.data!.active.map((a) => (
                          <li key={a.runId}>
                            <button className="w-full text-left text-sm" onClick={() => { setActiveOpen(false); navTo(`/app/runs/${a.runId}`) }}>
                              {a.name}
                              <span className="block text-xs text-muted-foreground">
                                {a.currentStage} · {Math.round(a.progress * 100)}%
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}
              </div>
              {lockHint ? (
                <Tooltip content={lockHint}>
                  <span className="hidden max-w-[220px] truncate text-[11px] text-muted-foreground md:inline">{lockHint}</span>
                </Tooltip>
              ) : null}
              <div className="flex items-center gap-2 text-sm" data-testid="model-health">
                <span className={`h-2 w-2 rounded-full ${online ? 'bg-success' : 'bg-danger'}`} />
                <span className="hidden text-muted-foreground sm:inline">
                  {online ? `Model online: ${llm?.genModel}` : health.isError ? 'Model unreachable' : 'Checking model…'}
                </span>
              </div>
              <Tooltip content={theme === 'dark' ? 'Light theme' : 'Dark theme'}>
                <Button variant="ghost" size="icon" onClick={toggle} data-testid="theme-toggle" aria-label="Toggle theme">
                  {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </Button>
              </Tooltip>
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 md:px-6">
            <Outlet />
          </main>
        </div>
      </div>
    </TooltipProvider>
  )
}
