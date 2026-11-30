import { GradientText } from '@/components/kit/GradientText'
import { Marquee } from '@/components/kit/Marquee'
import { Reveal } from '@/components/kit/Reveal'
import { SectionHeader } from '@/components/kit/SectionHeader'
import { SpotlightCard } from '@/components/kit/SpotlightCard'
import { Button } from '@/components/ui/button'
import { Pipeline } from '@/pages/landing/Pipeline'
import { Moon, Sun } from 'lucide-react'
import { useTheme } from '@/hooks/useTheme'
import { Link } from 'react-router-dom'
import { prefersReducedMotion } from '@/lib/motion'
import { motion } from 'motion/react'

const FEATURES = [
  { t: 'Groundability guard', d: 'Unsupported topics move to refusals. Blocked runs do not generate an agent that would have to guess.' },
  { t: 'Generated eval sets', d: 'Twenty-plus cases from the documents, including refusals and edges. Never hand-written for the demo.' },
  { t: 'Defended judge', d: 'Deterministic checks first. The LLM cannot overturn a failed citation or refusal check.' },
  { t: 'Targeted optimizer', d: 'At most three JSON patches. Dev-only critic. Holdout drop reverts the change.' },
  { t: 'Honest reports', d: 'Wilson CIs, what still fails, suspicion flags. Never “100% = works”.' },
  { t: 'Runs anywhere', d: 'A generic runner loads any AgentDefinition JSON. CLI or HTTP, no native function calling.' },
]

export function LandingPage() {
  const { theme, toggle } = useTheme()
  const reduce = prefersReducedMotion()

  return (
    <div className="relative min-h-svh overflow-x-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.22),transparent_55%)]" />
        <div className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(to_right,rgba(255,255,255,.12)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,.12)_1px,transparent_1px)] [background-size:56px_56px]" />
        {!reduce ? <div className="aurora" /> : null}
      </div>

      <header className="sticky top-0 z-40 border-b border-white/10 bg-background/55 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <span className="text-sm font-semibold tracking-tight">ForgeAI</span>
          <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#start">Start</a>
          </nav>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle theme" data-testid="landing-theme">
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button asChild data-testid="enter-workspace">
              <Link to="/app">Enter workspace</Link>
            </Button>
          </div>
        </div>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-20 md:grid-cols-2 md:py-28">
        <div>
          <motion.h1
            className="font-display text-4xl leading-[1.05] tracking-tight md:text-6xl"
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
          >
            Describe the agent. <GradientText>ForgeAI builds, tests, and proves it.</GradientText>
          </motion.h1>
          <p className="mt-5 max-w-md text-muted-foreground">
            A one-paragraph brief and a folder of documents. The factory returns a tested agent and an honest quality report.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button size="lg" asChild data-testid="hero-cta">
              <Link to="/app">Enter workspace</Link>
            </Button>
            <Button size="lg" variant="outline" asChild data-testid="watch-demo">
              <Link to="/app/new">Start a run</Link>
            </Button>
          </div>
        </div>
        <SpotlightCard className="p-5" data-testid="hero-preview">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Control room</p>
          <p className="mt-1 text-sm">Every stage records a pass or a fail. Nothing is hidden behind a trophy score.</p>
          <ul className="mt-4 space-y-2 text-sm text-muted-foreground">
            <li>Intake → documents chunked and embedded</li>
            <li>Groundability → unsupported topics refused</li>
            <li>Judge → remaining failures listed with a why</li>
          </ul>
        </SpotlightCard>
      </section>

      <Marquee items={['Grounded', '·', 'Tested', '·', 'Honest', '·', 'No guessed facts', '·', 'Citations required', '·']} />

      <section id="how" className="mx-auto max-w-6xl px-4 py-20">
        <Reveal>
          <SectionHeader kicker="How it works" title="Nine stages. None of them are a chatbot skin." body="Every step is logged, resumable, and visible in the control room." />
        </Reveal>
        <Reveal delay={0.1} className="mt-10">
          <Pipeline />
        </Reveal>
      </section>

      <section id="features" className="mx-auto max-w-6xl px-4 py-16">
        <Reveal>
          <SectionHeader kicker="Capabilities" title="A factory, not a prompt box." />
        </Reveal>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {FEATURES.map((f, i) => (
            <Reveal key={f.t} delay={i * 0.05}>
              <SpotlightCard className="h-full p-5">
                <h3 className="font-medium">{f.t}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{f.d}</p>
              </SpotlightCard>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16">
        <Reveal>
          <SectionHeader kicker="Honesty" title="Reports lead with what still fails" body="Passed checks and failed checks are both stored and shown. A high score is never treated as proof." />
        </Reveal>
      </section>

      <section id="start" className="mx-auto max-w-6xl px-4 py-16">
        <Reveal>
          <SectionHeader kicker="Your workspace" title="Start with a real brief and real documents." body="No seeded demo runs. The first evidence in the control room will be from your test." />
        </Reveal>
        <div className="mt-8 flex justify-center">
          <Button size="lg" asChild>
            <Link to="/app/new">Forge your first agent</Link>
          </Button>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-20">
        <div className="rounded-[20px] border border-indigo-400/20 bg-gradient-to-br from-indigo-500/15 via-violet-500/10 to-cyan-400/10 p-10 text-center">
          <h2 className="font-display text-3xl">Bring a brief. Leave with evidence.</h2>
          <Button className="mt-6" size="lg" asChild>
            <Link to="/app">Enter workspace</Link>
          </Button>
        </div>
      </section>

      <footer className="border-t border-border/60 py-8 text-center text-xs text-muted-foreground">
        ForgeAI · anonymous workspace identity · no login yet
      </footer>
    </div>
  )
}
