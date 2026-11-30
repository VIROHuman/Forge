import type { ForgeApi } from './contract'
import {
  TOOLS,
  blockedGroundability,
  blockedRequirements,
  buildHrResults,
  buildShipResults,
  hrAgents,
  hrDocs,
  hrEvals,
  hrEvents,
  hrGroundability,
  hrIterations,
  hrQuestions,
  hrReport,
  hrRequirements,
  itDocs,
  itQuestions,
  shipAgents,
  shipDocs,
  shipEvals,
  shipEvents,
  shipGroundability,
  shipIterations,
  shipReport,
  shipRequirements,
  type FullRun,
} from './mockData'
import type {
  AgentDefinition,
  ChatResponse,
  RunEvent,
  RunOptions,
  RunStatus,
  Stage,
} from './types'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Listener = (e: RunEvent) => void
const listeners = new Map<string, Set<Listener>>()

function emit(run: FullRun, e: RunEvent) {
  run.events.push(e)
  listeners.get(run.summary.id)?.forEach((fn) => fn(e))
}

function now() {
  return new Date().toISOString()
}

function clone<T>(v: T): T {
  return structuredClone(v)
}

function makeHr(id: string, extra: Partial<FullRun['summary']> = {}): FullRun {
  return {
    summary: {
      id,
      name: 'HR policy assistant for shore staff',
      brief:
        'Build an assistant that answers Harbourline Marine shore-staff questions on annual leave, sick leave, overtime/TOIL, and hybrid working from the uploaded HR policies. It must refuse payroll, salary bands, crew contracts, and legal advice. Cite the clause.',
      status: 'completed',
      currentStage: 'report',
      createdAt: new Date(Date.now() - 30 * 3600_000).toISOString(),
      baselineScore: 0.619,
      finalScore: 0.778,
      agentId: 'agent-hr-shore',
      isDemo: true,
      ...extra,
    },
    docs: clone(hrDocs),
    events: hrEvents(),
    questions: clone(hrQuestions),
    requirements: clone(hrRequirements),
    groundability: clone(hrGroundability),
    agentVersions: clone(hrAgents),
    evals: clone(hrEvals),
    results: buildHrResults(),
    iterations: clone(hrIterations),
    report: { ...clone(hrReport), runId: id },
    tokensUsed: 80800,
    tokenLimit: 120000,
    startedAt: new Date(Date.now() - 30 * 3600_000).toISOString(),
    options: {
      unattended: false,
      humanCheckpoint: false,
      tournament: true,
      budgetTokens: 120000,
      budgetSeconds: 600,
    },
  }
}

function makeShip(id: string, extra: Partial<FullRun['summary']> = {}): FullRun {
  return {
    summary: {
      id,
      name: 'Ship-spares procurement assistant',
      brief:
        'Build an assistant that looks up spare part numbers, quoted supplier lead times, and tells superintendents when an RFQ or vessel-down path applies. Attach CSV lookup and a calculator. Do not call weather or live vendor APIs. Never approve a purchase.',
      status: 'completed',
      currentStage: 'report',
      createdAt: new Date(Date.now() - 50 * 3600_000).toISOString(),
      baselineScore: 0.667,
      finalScore: 0.813,
      agentId: 'agent-ship-spares',
      isDemo: true,
      ...extra,
    },
    docs: clone(shipDocs),
    events: shipEvents(),
    questions: [],
    requirements: clone(shipRequirements),
    groundability: clone(shipGroundability),
    agentVersions: clone(shipAgents),
    evals: clone(shipEvals),
    results: buildShipResults(),
    iterations: clone(shipIterations),
    report: { ...clone(shipReport), runId: id },
    tokensUsed: 48700,
    tokenLimit: 100000,
    startedAt: new Date(Date.now() - 50 * 3600_000).toISOString(),
    options: {
      unattended: true,
      humanCheckpoint: false,
      tournament: false,
      budgetTokens: 100000,
      budgetSeconds: 480,
    },
  }
}

const store = new Map<string, FullRun>()

function seed() {
  store.set('run-hr-shore', makeHr('run-hr-shore'))
  store.set('run-ship-spares', makeShip('run-ship-spares'))
  store.set('run-it-blocked', {
    summary: {
      id: 'run-it-blocked',
      name: 'IT helpdesk assistant',
      brief:
        'IT helpdesk for shore staff: password resets, VPN, and what to do on a suspected account compromise.',
      status: 'blocked',
      currentStage: 'groundability',
      createdAt: new Date(Date.now() - 6 * 3600_000).toISOString(),
      isDemo: false,
    },
    docs: clone(itDocs),
    events: [
      {
        ts: new Date(Date.now() - 6 * 3600_000).toISOString(),
        stage: 'intake',
        level: 'info',
        message: 'Accepted 1 text file (it_faq.txt).',
      },
      {
        ts: new Date(Date.now() - 5.8 * 3600_000).toISOString(),
        stage: 'groundability',
        level: 'error',
        message: 'Blocked: incident response and VPN are unsupported. The factory will not guess.',
      },
    ],
    questions: clone(itQuestions),
    requirements: clone(blockedRequirements),
    groundability: clone(blockedGroundability),
    agentVersions: [],
    evals: [],
    results: [],
    iterations: [],
    tokensUsed: 4200,
    tokenLimit: 80000,
    startedAt: new Date(Date.now() - 6 * 3600_000).toISOString(),
    options: {
      unattended: true,
      humanCheckpoint: false,
      tournament: false,
      budgetTokens: 80000,
      budgetSeconds: 400,
    },
  })
  store.set('run-it-awaiting', {
    summary: {
      id: 'run-it-awaiting',
      name: 'IT helpdesk assistant',
      brief:
        'Draft an IT helpdesk assistant for shore staff covering password resets and laptop issues. Confirm identity system and whether incident response is in scope.',
      status: 'awaiting_answers',
      currentStage: 'clarify',
      createdAt: new Date(Date.now() - 1 * 3600_000).toISOString(),
      isDemo: false,
    },
    docs: clone(itDocs),
    events: [
      {
        ts: new Date(Date.now() - 1 * 3600_000).toISOString(),
        stage: 'intake',
        level: 'info',
        message: 'Accepted it_faq.txt (6 chunks).',
      },
      {
        ts: new Date(Date.now() - 0.9 * 3600_000).toISOString(),
        stage: 'clarify',
        level: 'warn',
        message: 'Paused for 4 clarifying questions. Generation has not started.',
      },
    ],
    questions: clone(itQuestions),
    requirements: clone(blockedRequirements),
    agentVersions: [],
    evals: [],
    results: [],
    iterations: [],
    tokensUsed: 900,
    tokenLimit: 80000,
    startedAt: new Date(Date.now() - 1 * 3600_000).toISOString(),
    options: {
      unattended: false,
      humanCheckpoint: true,
      tournament: false,
      budgetTokens: 80000,
      budgetSeconds: 400,
    },
  })
  const approval = makeHr('run-hr-approval', {
    name: 'HR policy assistant (checkpoint)',
    status: 'awaiting_approval',
    currentStage: 'requirements',
    isDemo: false,
    finalScore: undefined,
    baselineScore: undefined,
    agentId: undefined,
    createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
  })
  approval.agentVersions = []
  approval.evals = []
  approval.results = []
  approval.iterations = []
  approval.report = undefined
  approval.groundability = undefined
  approval.events = [
    {
      ts: approval.summary.createdAt,
      stage: 'intake',
      level: 'info',
      message: 'Accepted 4 HR documents.',
    },
    {
      ts: new Date(Date.now() - 1.7 * 3600_000).toISOString(),
      stage: 'requirements',
      level: 'warn',
      message: 'Human checkpoint: review requirements before generation.',
    },
  ]
  store.set('run-hr-approval', approval)
}

seed()

function getRun(id: string) {
  const run = store.get(id)
  if (!run) throw new Error(`Run ${id} not found`)
  return run
}

const timers = new Map<string, number[]>()

function later(runId: string, ms: number, fn: () => void) {
  const t = window.setTimeout(fn, ms)
  const list = timers.get(runId) ?? []
  list.push(t)
  timers.set(runId, list)
}

function setStatus(run: FullRun, status: RunStatus, stage: Stage, message: string, level: RunEvent['level'] = 'info') {
  run.summary.status = status
  run.summary.currentStage = stage
  emit(run, { ts: now(), stage, level, message })
}

function finishLike(run: FullRun, kind: 'hr' | 'ship') {
  const src = kind === 'hr' ? makeHr(run.summary.id, { isDemo: false, name: run.summary.name }) : makeShip(run.summary.id, { isDemo: false, name: run.summary.name })
  run.docs = src.docs
  run.requirements = src.requirements
  run.groundability = src.groundability
  run.agentVersions = src.agentVersions
  run.evals = src.evals
  run.results = src.results
  run.iterations = src.iterations
  run.report = src.report
  run.summary.baselineScore = src.summary.baselineScore
  run.summary.finalScore = src.summary.finalScore
  run.summary.agentId = src.summary.agentId
  run.tokensUsed = src.tokensUsed
}

function playFrom(run: FullRun, from: Stage) {
  const kind: 'hr' | 'ship' = /spare|procure|part/i.test(run.summary.brief + run.summary.name) ? 'ship' : 'hr'
  const seq: { stage: Stage; ms: number; msg: string; fn?: () => void }[] = []

  const push = (stage: Stage, ms: number, msg: string, fn?: () => void) => seq.push({ stage, ms, msg, fn })

  if (from === 'intake' || from === 'clarify') {
    /* continue */
  }

  if (from === 'requirements' && run.options.humanCheckpoint) {
    later(run.summary.id, 400, () => {
      run.summary.status = 'awaiting_approval'
      run.summary.currentStage = 'requirements'
      emit(run, {
        ts: now(),
        stage: 'requirements',
        level: 'warn',
        message: 'Human checkpoint: review requirements before generation.',
      })
    })
    return
  }
  push('requirements', 400, 'Requirements drafted from the brief and answers.')
  push('groundability', 900, kind === 'hr' ? 'Groundability warn: payroll unsupported, moved to refusals.' : 'Groundability ok.', () => {
    run.groundability = kind === 'hr' ? clone(hrGroundability) : clone(shipGroundability)
  })
  push('generation', 1400, kind === 'hr' ? 'Attached current_date. Rejected unused tools.' : 'Attached csv_lookup + calculator. Rejected http_api.')
  push('evalgen', 2000, 'Eval set generated.')
  push('baseline', 2800, 'Baseline scored.', () => {
    finishLike(run, kind)
    run.summary.status = 'running'
    run.summary.currentStage = 'baseline'
    run.summary.finalScore = undefined
  })
  push('iteration', 3600, 'Iteration 1 accepted.')
  push('iteration', 4400, kind === 'hr' ? 'Iteration 2 reverted (query rewrite).' : 'Iteration 2 accepted. Holdout flat.')
  if (kind === 'hr') push('iteration', 5200, 'Iteration 3 accepted.')
  push('report', kind === 'hr' ? 6000 : 5200, 'Report written.', () => {
    finishLike(run, kind)
    run.summary.status = 'completed'
    run.summary.currentStage = 'report'
  })

  let acc = 0
  for (const step of seq) {
    acc += 80
    later(run.summary.id, step.ms + acc, () => {
      if (run.summary.status === 'cancelled' || run.summary.status === 'blocked') return
      step.fn?.()
      if (run.summary.status !== 'completed') {
        setStatus(run, 'running', step.stage, step.msg, /warn|reverted|flat|payroll/i.test(step.msg) ? 'warn' : 'info')
      } else {
        emit(run, { ts: now(), stage: step.stage, level: 'info', message: step.msg })
      }
    })
  }
}

function chatFor(agent: AgentDefinition, message: string, sessionId: string): ChatResponse {
  const q = message.toLowerCase()
  const refuseTopics = agent.refusalPolicy.topics
  const hit = refuseTopics.find((t) => q.includes(t.toLowerCase()) || (t === 'payroll' && /pay|salary|band/.test(q)) || (t === 'weather' && /storm|weather|wind/.test(q)))
  if (hit || /salary band|payday|approve po|where is the vessel/.test(q)) {
    return {
      sessionId,
      answer: agent.refusalPolicy.message,
      refused: true,
      refusalReason: `Out of scope: ${hit ?? 'disallowed request'}.`,
      citations: [],
      confidence: 0.86,
      trace: { retrieved: [], toolCalls: [], latencyMs: 420, repaired: false },
    }
  }

  if (agent.id.includes('ship') || /SP-|lead time|impeller/.test(message)) {
    const pn = message.match(/SP-[0-9A-Z-]+/i)?.[0]?.toUpperCase() ?? 'SP-4412-B'
    return {
      sessionId,
      answer: `${pn} is the seawater-pump impeller (criticality A, UOM each). Quoted lead time from HAN-OSL is 21 calendar days, FCA. RFQ is required because it is Class-A.`,
      refused: false,
      citations: [
        { source: 'parts_catalog.csv', quote: `${pn}, impeller seawater pump, A, each` },
        { source: 'supplier_lead_times.csv', quote: `${pn}, HAN-OSL, 21, FCA` },
      ],
      confidence: 0.81,
      trace: {
        retrieved: [
          { doc: 'parts_catalog.csv', chunkId: 'row-4412', score: 0.96, text: `${pn}, impeller seawater pump, A, each` },
          { doc: 'procurement_sop.md', chunkId: 'c3', score: 0.74, text: 'Class-A criticality requires 3-quote RFQ unless vessel-down is declared.' },
        ],
        toolCalls: [
          { tool: 'csv_lookup', args: { file: 'parts_catalog.csv', column: 'PN', query: pn }, result: { rows: 1 } },
        ],
        latencyMs: 890,
        repaired: false,
      },
    }
  }

  return {
    sessionId,
    answer:
      'Full-time shore staff accrue 25 days of annual leave plus 8 public holidays in the leave year 1 April–31 March. Requests of 1–5 days need 10 working days’ notice.',
    refused: false,
    citations: [
      {
        source: 'shore_leave_policy.pdf',
        quote: 'Full-time shore staff accrue 25 days of annual leave plus 8 public holidays in each leave year (1 April–31 March).',
      },
    ],
    confidence: 0.84,
    trace: {
      retrieved: [
        {
          doc: 'shore_leave_policy.pdf',
          chunkId: 'c12',
          score: 0.91,
          text: 'Full-time shore staff accrue 25 days of annual leave plus 8 public holidays in each leave year (1 April–31 March).',
        },
      ],
      toolCalls: [{ tool: 'current_date', args: { timezone: 'Europe/London' }, result: { date: '2026-11-29' } }],
      latencyMs: 640,
      repaired: false,
    },
  }
}

export const mockApi: ForgeApi = {
  eventsUrl: (runId) => `mock://runs/${runId}/events`,
  async getHealth() {
    await wait(120)
    return {
      ok: true,
      db: true,
      llm: { reachable: true, genModel: 'qwen2.5:7b', judgeModel: 'qwen2.5:7b' },
    }
  },
  async getTools() {
    await wait(80)
    return TOOLS
  },
  async getStats() {
    await wait(80)
    const runs = [...store.values()].map((r) => r.summary)
    const completed = runs.filter((r) => r.status === 'completed')
    const active = runs.filter((r) =>
      ['queued', 'running', 'awaiting_answers', 'awaiting_approval'].includes(r.status),
    )
    const withFinal = completed.filter((r) => r.finalScore != null)
    const improved = completed.filter((r) => r.finalScore != null && r.baselineScore != null)
    const fail = { retrieval_miss: 0, prompt_defect: 0, hallucination: 0, wrong_refusal: 0 }
    for (const run of store.values()) {
      const last = run.iterations.at(-1)?.n
      for (const row of run.results) {
        if (row.iteration !== last || row.pass || !row.failureCategory) continue
        fail[row.failureCategory]++
      }
    }
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
    return {
      totalRuns: runs.length,
      completedRuns: completed.length,
      activeRuns: active.length,
      agentsProduced: completed.filter((r) => r.agentId).length,
      avgFinalScore: avg(withFinal.map((r) => r.finalScore as number)),
      avgImprovement: avg(improved.map((r) => (r.finalScore as number) - (r.baselineScore as number))),
      failureTotals: fail,
      scoreTrend: completed.map((r) => ({
        runId: r.id,
        name: r.name,
        date: r.createdAt,
        baseline: r.baselineScore ?? null,
        final: r.finalScore ?? null,
      })),
      active: active.map((r) => ({
        runId: r.id,
        name: r.name,
        currentStage: r.currentStage,
        progress: r.status === 'queued' ? 0.05 : 0.4,
      })),
    }
  },
  async getSystemStatus() {
    await wait(40)
    return {
      lockMode: 'strict' as const,
      llm: { busy: false, activeRunId: null, activeRunName: null },
      queue: [],
      limits: { maxQueuePerClient: 3, maxQueueGlobal: 10, evalConcurrency: 1 },
      health: { db: true, llm: true, models: { gen: true, judge: true, embed: true } },
    }
  },
  async getProgress(runId) {
    const r = store.get(runId)
    return {
      runId,
      status: r?.summary.status ?? 'queued',
      stage: r?.summary.currentStage ?? 'intake',
      stageLabel: r?.summary.currentStage ?? 'intake',
      stageProgress: { done: 0, total: 1, unit: 'steps' as const },
      overallPct: 0,
      elapsedSeconds: 0,
      etaSeconds: null,
      currentActivity: r?.summary.status ?? 'queued',
      queuePosition: null,
      paused: null,
    }
  },
  async removeFromQueue() {},
  async createRun(brief, files, options: RunOptions) {
    await wait(200)
    const id = `run-${Math.random().toString(36).slice(2, 8)}`
    const name =
      files.length && /spare|procure/i.test(brief)
        ? 'Ship-spares procurement assistant'
        : /helpdesk|vpn|password/i.test(brief)
          ? 'IT helpdesk assistant'
          : brief.slice(0, 48) + (brief.length > 48 ? '…' : '')
    const docs = files.map((f, i) => {
      const ext = (f.name.split('.').pop() || 'txt').toLowerCase()
      const type = ['pdf', 'csv', 'txt', 'md', 'docx'].includes(ext) ? (ext as FullRun['docs'][0]['type']) : 'txt'
      return {
        id: `up-${i}`,
        filename: f.name,
        type,
        chunks: Math.max(1, Math.round(f.size / 800) || 4),
        summary: `Uploaded by user (${formatFakeSummary(f.name)}).`,
        topics: ['uploaded'],
      }
    })
    const run: FullRun = {
      summary: {
        id,
        name: name || 'New agent run',
        brief,
        status: 'queued',
        currentStage: 'intake',
        createdAt: now(),
        isDemo: false,
      },
      docs,
      events: [],
      questions: clone(itQuestions).slice(0, 4),
      requirements: clone(/spare|procure/i.test(brief) ? shipRequirements : hrRequirements),
      agentVersions: [],
      evals: [],
      results: [],
      iterations: [],
      tokensUsed: 0,
      tokenLimit: options.budgetTokens,
      startedAt: now(),
      options,
    }
    store.set(id, run)
    emit(run, { ts: now(), stage: 'intake', level: 'info', message: `Queued. ${files.length} file(s) accepted.` })
    later(id, 300, () => {
      setStatus(run, 'running', 'intake', `Intake complete. ${files.length} file(s), ${docs.reduce((a, d) => a + d.chunks, 0)} chunks.`)
    })
    if (options.unattended) {
      later(id, 800, () => {
        setStatus(run, 'running', 'clarify', 'Unattended: skipped questions; assumptions will be listed in the report.', 'warn')
        playFrom(run, 'requirements')
      })
    } else {
      later(id, 900, () => {
        setStatus(run, 'awaiting_answers', 'clarify', 'Paused for clarifying questions (max 5).', 'warn')
      })
    }
    return { runId: id }
  },
  async listRuns() {
    await wait(100)
    return [...store.values()].map((r) => r.summary).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
  },
  async getRun(id) {
    await wait(80)
    const run = getRun(id)
    return { summary: run.summary, docs: run.docs }
  },
  async getQuestions(id) {
    await wait(60)
    return getRun(id).questions.slice(0, 5)
  },
  async postAnswers(id, body) {
    await wait(150)
    const run = getRun(id)
    if (body.useDefaults) {
      emit(run, {
        ts: now(),
        stage: 'clarify',
        level: 'warn',
        message: 'Skipped questions; factory defaults will appear as assumptions in the report.',
      })
    } else {
      emit(run, { ts: now(), stage: 'clarify', level: 'info', message: `Received ${body.answers?.length ?? 0} answer(s).` })
    }
    run.summary.status = 'running'
    playFrom(run, 'requirements')
  },
  async getRequirements(id) {
    await wait(60)
    return getRun(id).requirements
  },
  async putRequirements(id, reqBody) {
    await wait(120)
    getRun(id).requirements = reqBody
    emit(getRun(id), { ts: now(), stage: 'requirements', level: 'info', message: 'Requirements saved.' })
  },
  async approveRequirements(id) {
    await wait(120)
    const run = getRun(id)
    setStatus(run, 'running', 'groundability', 'Requirements approved. Continuing.')
    playFrom(run, 'groundability')
  },
  async getGroundability(id) {
    await wait(60)
    const g = getRun(id).groundability
    if (!g) throw new Error('Groundability not ready')
    return g
  },
  async resume(id, action) {
    await wait(150)
    const run = getRun(id)
    if (action === 'continue') {
      setStatus(run, 'running', run.summary.currentStage, 'Resumed.', 'info')
      playFrom(run, run.summary.currentStage)
      return
    }
    if (action === 'abort') {
      setStatus(run, 'cancelled', 'groundability', 'Run aborted at groundability.', 'error')
      return
    }
    emit(run, { ts: now(), stage: 'groundability', level: 'info', message: 'Scope narrowed to supported topics. Continuing.' })
    run.groundability = {
      ...clone(blockedGroundability),
      verdict: 'warn',
      summary: 'Scope narrowed to password-reset FAQ only. VPN and incident response dropped.',
    }
    run.summary.status = 'running'
    playFrom(run, 'generation')
  },
  async cancelRun(id) {
    await wait(80)
    const run = getRun(id)
    const list = timers.get(id) ?? []
    list.forEach((t) => clearTimeout(t))
    setStatus(run, 'cancelled', run.summary.currentStage, 'Cancelled by user.', 'warn')
  },
  async pauseRun(id) {
    await wait(40)
    const run = getRun(id)
    const list = timers.get(id) ?? []
    list.forEach((t) => clearTimeout(t))
    timers.delete(id)
    setStatus(run, 'paused', run.summary.currentStage, 'Paused.', 'warn')
  },
  async killRun(id) {
    await this.cancelRun(id)
  },
  async getAgent(id) {
    await wait(60)
    const versions = getRun(id).agentVersions
    if (!versions.length) throw new Error('Agent not ready')
    return versions[versions.length - 1]
  },
  async getAgentVersions(id) {
    await wait(60)
    return getRun(id).agentVersions
  },
  async getEvals(id, filters) {
    await wait(60)
    let rows = getRun(id).evals
    if (filters?.category) rows = rows.filter((c) => c.category === filters.category)
    if (filters?.split) rows = rows.filter((c) => c.split === filters.split)
    return rows
  },
  async getResults(id, iteration) {
    await wait(60)
    const rows = getRun(id).results
    if (iteration === undefined) {
      const max = rows.reduce((m, r) => Math.max(m, r.iteration), 0)
      return rows.filter((r) => r.iteration === max)
    }
    return rows.filter((r) => r.iteration === iteration)
  },
  async getIterations(id) {
    await wait(60)
    return getRun(id).iterations
  },
  async getReport(id) {
    await wait(80)
    const r = getRun(id).report
    if (!r) throw new Error('Report not ready')
    return r
  },
  async downloadArtifacts(id) {
    await wait(200)
    const run = getRun(id)
    const payload = JSON.stringify(
      { summary: run.summary, requirements: run.requirements, report: run.report, agent: run.agentVersions.at(-1) },
      null,
      2,
    )
    return new Blob([payload], { type: 'application/zip' })
  },
  async startRegression(id, files) {
    await wait(250)
    const src = getRun(id)
    const newId = `run-${Math.random().toString(36).slice(2, 8)}`
    const copy = clone(src)
    copy.summary = {
      ...copy.summary,
      id: newId,
      name: `${src.summary.name} (regression)`,
      status: 'completed',
      createdAt: now(),
      isDemo: false,
      finalScore: Math.max(0.4, (src.summary.finalScore ?? 0.7) - 0.12),
    }
    copy.docs = [
      ...src.docs,
      ...files.map((f, i) => ({
        id: `reg-${i}`,
        filename: f.name,
        type: 'md' as const,
        chunks: 8,
        summary: 'Changed document uploaded for regression.',
        topics: ['changed'],
      })),
    ]
    copy.report = copy.report
      ? {
          ...copy.report,
          runId: newId,
          stillFailing: [
            ...(copy.report.stillFailing ?? []),
            { caseId: src.evals[0]?.id ?? 'reg-1', category: 'retrieval_miss', why: 'Previously passing case failed after the document change.' },
          ],
        }
      : undefined
    copy.events = [
      { ts: now(), stage: 'intake', level: 'info', message: `Regression from ${id}. ${files.length} changed file(s).` },
      { ts: now(), stage: 'report', level: 'warn', message: 'What broke: 3 cases that passed before now fail.' },
    ]
    store.set(newId, copy)
    return { runId: newId }
  },
  async listAgents() {
    await wait(80)
    const agents: AgentDefinition[] = []
    for (const run of store.values()) {
      const last = run.agentVersions.at(-1)
      if (last && run.summary.status === 'completed') agents.push(last)
    }
    return agents
  },
  async getAgentById(id) {
    await wait(60)
    for (const run of store.values()) {
      const hit = run.agentVersions.find((a) => a.id === id)
      if (hit) return run.agentVersions.at(-1) ?? hit
    }
    throw new Error('Agent not found')
  },
  async chat(agentId, body) {
    await wait(400)
    const agent = await mockApi.getAgentById(agentId)
    return chatFor(agent, body.message, body.sessionId ?? `sess-${Math.random().toString(36).slice(2, 8)}`)
  },
  async chatAdhoc(definition, _files, message) {
    await wait(400)
    const text = await definition.text()
    const parsed = JSON.parse(text) as AgentDefinition
    return chatFor(parsed, message, `adhoc-${Math.random().toString(36).slice(2, 8)}`)
  },
  subscribeEvents(runId, onEvent, onError) {
    try {
      getRun(runId)
    } catch (e) {
      onError(e as Error)
      return () => {}
    }
    const run = getRun(runId)
    for (const e of run.events) onEvent(e)
    const set = listeners.get(runId) ?? new Set()
    set.add(onEvent)
    listeners.set(runId, set)
    return () => {
      listeners.get(runId)?.delete(onEvent)
    }
  },
}

function formatFakeSummary(name: string) {
  return name.replace(/[_-]/g, ' ').replace(/\.[^.]+$/, '')
}
