import fs from 'node:fs'
import path from 'node:path'
import { config } from './config.js'
import { putRun, type RunRecord } from './db/store.js'
import type { AgentDefinition, EvalCase, Iteration, Report, Requirements, GroundabilityReport } from './types.js'

export function seedDemos() {
  for (const name of ['hr-policy', 'ship-spares']) {
    const dir = path.join(config.demosDir, name, 'artifacts')
    if (!fs.existsSync(dir)) continue
    const reportPath = path.join(dir, 'report.json')
    const reqPath = path.join(dir, 'requirements.json')
    if (!fs.existsSync(reportPath)) continue
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8')) as Report
    const requirements = fs.existsSync(reqPath)
      ? (JSON.parse(fs.readFileSync(reqPath, 'utf8')) as Requirements)
      : undefined
    const agent = readJson<AgentDefinition>(dir, 'agent.final.json')
    const evals = readJson<EvalCase[]>(dir, 'evals.json') ?? []
    const groundability = readJson<GroundabilityReport>(dir, 'groundability.json')
    const iterations = readJson<Iteration[]>(dir, 'scorecard.json')
    const runId = name === 'hr-policy' ? 'run-hr-shore' : 'run-ship-spares'
    const rec: RunRecord = {
      summary: {
        id: runId,
        name: name === 'hr-policy' ? 'HR policy assistant for shore staff' : 'Ship-spares procurement assistant',
        brief: fs.existsSync(path.join(config.demosDir, name, 'brief.txt'))
          ? fs.readFileSync(path.join(config.demosDir, name, 'brief.txt'), 'utf8')
          : report.markdown.slice(0, 200),
        status: 'completed',
        currentStage: 'report',
        createdAt: new Date().toISOString(),
        isDemo: true,
        baselineScore: report.iterations[0]?.scoreAfter,
        finalScore: report.finalScore,
        agentId: agent?.id,
      },
      options: {
        unattended: true,
        humanCheckpoint: false,
        tournament: Boolean(report.tournament),
        budgetTokens: 120000,
        budgetSeconds: 900,
      },
      docs: [],
      chunks: [],
      questions: readJson(dir, 'questions.json') ?? [],
      requirements,
      groundability,
      agents: agent ? [agent] : [],
      evals,
      results: [],
      iterations: report.iterations?.length ? report.iterations : (iterations as Iteration[]) ?? [],
      report,
      events: [
        {
          ts: new Date().toISOString(),
          stage: 'report',
          level: 'info',
          message: 'Seeded demo run from committed artifacts (read-only).',
        },
      ],
      waiters: {},
    }
    const profiles = readJson<{ filename: string; type: string; summary: string; topics: string[]; chunks?: number }[]>(
      dir,
      'doc_profiles.json',
    )
    if (profiles) {
      rec.docs = profiles.map((p, i) => ({
        id: `demo-doc-${i}`,
        filename: p.filename,
        type: (p.type as 'pdf' | 'csv' | 'txt' | 'md' | 'docx') ?? 'md',
        chunks: p.chunks ?? 1,
        summary: p.summary,
        topics: p.topics ?? [],
        headings: [],
        entities: [],
        text: '',
      }))
    }
    putRun(rec)
  }
}

function readJson<T>(dir: string, file: string): T | undefined {
  const p = path.join(dir, file)
  if (!fs.existsSync(p)) return undefined
  return JSON.parse(fs.readFileSync(p, 'utf8')) as T
}
