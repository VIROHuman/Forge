import { Router } from 'express'
import { visibleRecords } from '../db/store.js'

const FAIL = ['retrieval_miss', 'prompt_defect', 'hallucination', 'wrong_refusal'] as const

export const statsRouter = Router()

statsRouter.get('/stats', (req, res) => {
  const recs = visibleRecords(req.clientId, req.isAdmin)
  const completed = recs.filter((r) => r.summary.status === 'completed')
  const activeRecs = recs.filter((r) =>
    ['queued', 'running', 'awaiting_answers', 'awaiting_approval'].includes(r.summary.status),
  )
  const withScores = completed.filter((r) => r.summary.finalScore != null)
  const avgFinalScore =
    withScores.length === 0 ? null : withScores.reduce((s, r) => s + (r.summary.finalScore ?? 0), 0) / withScores.length
  const improved = completed.filter((r) => r.summary.finalScore != null && r.summary.baselineScore != null)
  const avgImprovement =
    improved.length === 0
      ? null
      : improved.reduce((s, r) => s + ((r.summary.finalScore ?? 0) - (r.summary.baselineScore ?? 0)), 0) / improved.length

  const failureTotals = { retrieval_miss: 0, prompt_defect: 0, hallucination: 0, wrong_refusal: 0 }
  for (const rec of recs) {
    const last = rec.iterations.at(-1)?.n
    for (const row of rec.results) {
      if (row.iteration !== last || row.pass) continue
      const cat = row.failureCategory
      if (cat && FAIL.includes(cat)) failureTotals[cat]++
    }
  }

  const STAGE_PROGRESS: Record<string, number> = {
    intake: 0.08,
    clarify: 0.16,
    requirements: 0.24,
    groundability: 0.36,
    generation: 0.5,
    evalgen: 0.62,
    baseline: 0.74,
    iteration: 0.88,
    report: 1,
  }

  res.json({
    totalRuns: recs.length,
    completedRuns: completed.length,
    activeRuns: activeRecs.length,
    agentsProduced: completed.filter((r) => r.summary.agentId || r.agents.length).length,
    avgFinalScore,
    avgImprovement,
    failureTotals,
    scoreTrend: completed.map((r) => ({
      runId: r.summary.id,
      name: r.summary.name,
      date: r.summary.createdAt,
      baseline: r.summary.baselineScore ?? null,
      final: r.summary.finalScore ?? null,
    })),
    active: activeRecs.map((r) => ({
      runId: r.summary.id,
      name: r.summary.name,
      currentStage: r.summary.currentStage,
      progress: (r.progress?.overallPct ?? (STAGE_PROGRESS[r.summary.currentStage] ?? 0.1) * 100) / 100,
    })),
  })
})
