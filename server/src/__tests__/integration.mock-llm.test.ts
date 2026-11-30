import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { setLlm } from '../llm/generateJson.js'
import { createMockClient } from '../llm/mockLlm.js'
import { createQueuedRun } from '../orchestrator.js'
import { getRun } from '../db/store.js'
import { LIMITS } from '../config.js'

setLlm(createMockClient())

describe('tiny 2-doc factory with mock LLM', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-int-'))
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('runs unattended and produces an agent + evals', async () => {
    fs.writeFileSync(path.join(dir, 'a.md'), '# Leave\n\nFull-time staff accrue 25 days of annual leave plus 8 public holidays.\nNotice is 10 working days for short leave.')
    fs.writeFileSync(path.join(dir, 'b.md'), '# Overtime\n\nUnagreed extra hours are paid at 1.5x weekday.\nTOIL is 1.0x when pre-agreed.')
    const runId = createQueuedRun({
      name: 'tiny-hr',
      brief: 'Answer leave and overtime questions from the two policies. Refuse payroll and salary bands.',
      files: [
        { originalname: 'a.md', buffer: fs.readFileSync(path.join(dir, 'a.md')) },
        { originalname: 'b.md', buffer: fs.readFileSync(path.join(dir, 'b.md')) },
      ],
      options: {
        unattended: true,
        humanCheckpoint: false,
        tournament: false,
        budgetTokens: 50000,
        budgetSeconds: 120,
      },
    })
    const t0 = Date.now()
    while (Date.now() - t0 < 90000) {
      const rec = getRun(runId)
      if (['completed', 'failed', 'cancelled'].includes(rec.summary.status)) break
      await new Promise((r) => setTimeout(r, 250))
    }
    const rec = getRun(runId)
    const trail = rec.events.map((e) => `${e.level}:${e.message}`).join(' | ')
    expect(rec.summary.status, trail).toBe('completed')
    expect(rec.questions.length).toBeLessThanOrEqual(LIMITS.maxQuestions)
    expect(rec.agents.length).toBeGreaterThan(0)
    expect(rec.evals.length).toBeGreaterThanOrEqual(LIMITS.evalMinCases)
    expect(rec.agents.at(-1)!.tools.find((t) => t.name === 'http_api')).toBeUndefined()
    expect(rec.report).toBeTruthy()
    expect(rec.iterations.length).toBeGreaterThanOrEqual(1)
    expect(rec.iterations.length).toBeLessThanOrEqual(1 + LIMITS.maxIterations)
  }, 100000)
})
