import { AppShell } from '@/components/layout/AppShell'
import { envError } from '@/lib/env'
import { ChatPage } from '@/pages/ChatPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { DemosPage } from '@/pages/DemosPage'
import { LandingPage } from '@/pages/LandingPage'
import { NewRunPage } from '@/pages/NewRunPage'
import { RunPage } from '@/pages/RunPage'
import { RunsPage } from '@/pages/RunsPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { ToolsPage } from '@/pages/ToolsPage'
import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'

export default function App() {
  const err = envError()
  if (err) {
    return (
      <div className="flex min-h-svh items-center justify-center p-8">
        <div className="max-w-md rounded-[18px] border border-danger/40 bg-card p-6">
          <h1 className="text-lg font-semibold">Environment error</h1>
          <p className="mt-2 text-sm text-muted-foreground">{err}</p>
          <p className="mt-4 text-xs text-muted-foreground">Set VITE_API_URL in .env (for example http://localhost:8080/api).</p>
        </div>
      </div>
    )
  }
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route element={<AppShell />}>
        <Route path="/app" element={<PageFade><DashboardPage /></PageFade>} />
        <Route path="/app/new" element={<PageFade><NewRunPage /></PageFade>} />
        <Route path="/app/runs" element={<PageFade><RunsPage /></PageFade>} />
        <Route path="/app/runs/:id" element={<PageFade><RunPage /></PageFade>} />
        <Route path="/app/chat" element={<PageFade><ChatPage /></PageFade>} />
        <Route path="/app/demos" element={<PageFade><DemosPage /></PageFade>} />
        <Route path="/app/tools" element={<PageFade><ToolsPage /></PageFade>} />
        <Route path="/app/settings" element={<PageFade><SettingsPage /></PageFade>} />
      </Route>
      <Route path="/runs" element={<Navigate to="/app/runs" replace />} />
      <Route path="/runs/:id" element={<LegacyRun />} />
      <Route path="/chat" element={<Navigate to="/app/chat" replace />} />
      <Route path="/demos" element={<Navigate to="/app/demos" replace />} />
      <Route path="/tools" element={<Navigate to="/app/tools" replace />} />
      <Route path="/settings" element={<Navigate to="/app/settings" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

function LegacyRun() {
  const loc = useLocation()
  const id = loc.pathname.split('/').pop()
  return <Navigate to={`/app/runs/${id}`} replace />
}

function PageFade({ children }: { children: ReactNode }) {
  const reduce =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduce) return <>{children}</>
  return (
    <AnimatePresence mode="wait">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
        {children}
      </motion.div>
    </AnimatePresence>
  )
}
