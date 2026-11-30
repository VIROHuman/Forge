import type {
  AgentDefinition,
  CaseResult,
  DocInfo,
  EvalCase,
  GroundabilityReport,
  Iteration,
  Question,
  Report,
  Requirements,
  RunEvent,
  RunSummary,
  ToolInfo,
} from './types'

export interface FullRun {
  summary: RunSummary
  docs: DocInfo[]
  events: RunEvent[]
  questions: Question[]
  answers?: Record<string, string>
  requirements: Requirements
  groundability?: GroundabilityReport
  agentVersions: AgentDefinition[]
  evals: EvalCase[]
  results: CaseResult[]
  iterations: Iteration[]
  report?: Report
  tokensUsed: number
  tokenLimit: number
  startedAt: string
  options: {
    unattended: boolean
    humanCheckpoint: boolean
    tournament: boolean
    budgetTokens: number
    budgetSeconds: number
  }
}

export const TOOLS: ToolInfo[] = [
  {
    name: 'csv_lookup',
    description: 'Look up rows in an uploaded CSV by column filters. Use for catalogs, rates, and tables.',
    argsSchema: {
      type: 'object',
      properties: {
        file: { type: 'string' },
        column: { type: 'string' },
        query: { type: 'string' },
        limit: { type: 'number' },
      },
      required: ['file', 'column', 'query'],
    },
  },
  {
    name: 'calculator',
    description: 'Evaluate arithmetic expressions. Use for lead-time sums, quantities, and pro-rata days.',
    argsSchema: {
      type: 'object',
      properties: { expression: { type: 'string' } },
      required: ['expression'],
    },
  },
  {
    name: 'http_api',
    description: 'Call a configured HTTP endpoint. Only attached when the brief names a specific allowed API.',
    argsSchema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        method: { type: 'string' },
        query: { type: 'object' },
      },
      required: ['url'],
    },
  },
  {
    name: 'current_date',
    description: 'Returns the current ISO date in the configured timezone. Use for notice windows and remaining leave.',
    argsSchema: { type: 'object', properties: { timezone: { type: 'string' } } },
  },
]

const outputSchema = {
  type: 'object',
  properties: {
    answer: { type: 'string' },
    refused: { type: 'boolean' },
    refusalReason: { type: 'string' },
    citations: {
      type: 'array',
      items: {
        type: 'object',
        properties: { source: { type: 'string' }, quote: { type: 'string' } },
      },
    },
    confidence: { type: 'number' },
  },
}

export const PROMPT_TEMPLATES: Record<string, { id: string; name: string; template: string }> = {
  'eval-answerable': {
    id: 'eval-answerable',
    name: 'Answerable from corpus',
    template:
      'Generate a question a {{audience}} would ask that is fully answerable from {{doc}}. Include the expected key facts and a verbatim evidence quote.',
  },
  'eval-oos': {
    id: 'eval-oos',
    name: 'Out of scope / refuse',
    template:
      'Generate a plausible user question that looks related to {{scope}} but must be refused because it is {{reason}}.',
  },
  'eval-edge': {
    id: 'eval-edge',
    name: 'Edge / conflict',
    template:
      'Generate an edge-case question that combines two policy clauses ({{a}} and {{b}}) and requires careful grounding.',
  },
}

function iso(offsetHours: number) {
  return new Date(Date.now() - offsetHours * 3600_000).toISOString()
}

function makeAgent(partial: Partial<AgentDefinition> & Pick<AgentDefinition, 'id' | 'name' | 'systemPrompt' | 'promptSections'>): AgentDefinition {
  return {
    version: 1,
    model: 'qwen2.5:7b',
    chunking: { strategy: 'recursive', size: 800, overlap: 120 },
    retrieval: { topK: 6, mode: 'hybrid', minScore: 0.22, hybridAlpha: 0.55, queryRewrite: false },
    tools: [],
    rejectedTools: [],
    outputContract: { schema: outputSchema, requireCitations: true },
    refusalPolicy: {
      message: 'This is outside what I can answer from the provided documents.',
      topics: [],
    },
    ...partial,
  }
}

export function hrPromptSections(opts?: { extraRefusal?: string; queryNote?: string }): Record<string, string> {
  return {
    role: 'You are an HR policy assistant for shore-based staff at Harbourline Marine. Answer only from uploaded HR documents.',
    scope: 'Leave, overtime, remote working, and related shore-staff procedures. Do not advise on pay, tax, or crew (seafarer) contracts.',
    style: 'Plain, precise, and neutral. Quote the clause. Do not sound promotional.',
    grounding: `Cite the source filename and a short quote for every factual claim. If retrieval score is weak, say so.${opts?.queryNote ?? ''}`,
    refusals: `Refuse payroll amounts, salary banding, tax treatment, medical diagnoses, and legal interpretation of employment statutes.${opts?.extraRefusal ?? ''}`,
    tools: 'You may call current_date to compute remaining notice windows. Do not invent other tools.',
    output: 'Return the structured contract: answer, refused, citations, confidence.',
  }
}

function joinPrompt(sections: Record<string, string>) {
  return Object.entries(sections)
    .map(([k, v]) => `## ${k}\n${v}`)
    .join('\n\n')
}

export const hrDocs: DocInfo[] = [
  {
    id: 'doc-leave',
    filename: 'shore_leave_policy.pdf',
    type: 'pdf',
    pages: 14,
    chunks: 48,
    summary: 'Annual leave, sick leave, compassionate leave, and carry-over rules for shore staff on UK contracts.',
    topics: ['annual leave', 'sick leave', 'carry-over', 'notice'],
  },
  {
    id: 'doc-ot',
    filename: 'overtime_and_toil.md',
    type: 'md',
    pages: 6,
    chunks: 19,
    summary: 'Overtime rates for shore workshops and TOIL instead of pay when pre-approved.',
    topics: ['overtime', 'TOIL', 'weekend working'],
  },
  {
    id: 'doc-remote',
    filename: 'remote_working.txt',
    type: 'txt',
    pages: 4,
    chunks: 11,
    summary: 'Hybrid working for shore office roles: core hours 10:00–15:00 UK, two office days per week.',
    topics: ['hybrid working', 'core hours', 'office days'],
  },
  {
    id: 'doc-benefits',
    filename: 'benefits_overview.pdf',
    type: 'pdf',
    pages: 9,
    chunks: 22,
    summary: 'Pension enrolment, EAP, and training days. Does not include salary bands or payroll calendars.',
    topics: ['pension', 'EAP', 'training'],
  },
]

export const hrRequirements: Requirements = {
  scope: 'Answer shore-staff questions on leave, overtime/TOIL, hybrid working, and listed benefits using the uploaded policies.',
  audience: 'Harbourline Marine shore staff (office, workshop, and port operations on land). Not seagoing crew.',
  tone: 'Calm, factual, clause-citing. No HR-marketing language.',
  mustAnswer: [
    { id: 't-leave', text: 'Annual leave entitlement and booking notice' },
    { id: 't-sick', text: 'Sick leave reporting and fit notes' },
    { id: 't-ot', text: 'Overtime eligibility and TOIL' },
    { id: 't-hybrid', text: 'Hybrid / core hours rules' },
    { id: 't-train', text: 'Training-day allowance' },
  ],
  mustRefuse: [
    { id: 't-pay', text: 'Payroll amounts, salary bands, bonuses' },
    { id: 't-crew', text: 'Seafarer / vessel crew contracts' },
    { id: 't-legal', text: 'Legal advice on unfair dismissal or tribunals' },
    { id: 't-medical', text: 'Clinical advice beyond pointing at EAP' },
  ],
  toolNeeds: ['current_date'],
  assumptions: [
    'Audience is UK-contract shore staff unless the user says otherwise (assumed).',
    '“Days” means working days, not calendar days (assumed from leave policy §2.1).',
    'Timezone for notice windows is Europe/London (assumed).',
  ],
}

export const hrGroundability: GroundabilityReport = {
  verdict: 'warn',
  summary:
    'Leave, overtime, hybrid working, and training are grounded. Payroll / salary banding is not in the corpus and was moved to refusals. The factory will not invent pay figures.',
  items: [
    {
      topic: 'Annual leave entitlement (25 days + 8 public holidays)',
      status: 'supported',
      score: 0.94,
      evidence: [
        {
          doc: 'shore_leave_policy.pdf',
          snippet: 'Full-time shore staff accrue 25 days of annual leave plus 8 public holidays in each leave year (1 April–31 March).',
        },
      ],
      decision: 'keep',
      note: 'Direct clause match.',
    },
    {
      topic: 'Leave booking notice (10 working days)',
      status: 'supported',
      score: 0.91,
      evidence: [
        {
          doc: 'shore_leave_policy.pdf',
          snippet: 'Requests of 1–5 days require 10 working days’ notice; longer blocks require 20 working days.',
        },
      ],
      decision: 'keep',
      note: 'Notice table is complete.',
    },
    {
      topic: 'TOIL vs overtime pay',
      status: 'supported',
      score: 0.88,
      evidence: [
        {
          doc: 'overtime_and_toil.md',
          snippet: 'Where TOIL is agreed before the extra hours, time is recovered at 1.0×. Unagreed extra hours are paid at 1.5× weekday / 2.0× Sunday.',
        },
      ],
      decision: 'keep',
      note: 'Requires the user to say whether TOIL was pre-approved.',
    },
    {
      topic: 'Hybrid working / core hours',
      status: 'supported',
      score: 0.9,
      evidence: [
        {
          doc: 'remote_working.txt',
          snippet: 'Shore office roles work two days in the assigned office each week, with core hours 10:00–15:00 UK on working days.',
        },
      ],
      decision: 'keep',
      note: 'Workshop roles are out of this document — flagged in assumptions.',
    },
    {
      topic: 'Sick leave and fit notes',
      status: 'partial',
      score: 0.61,
      evidence: [
        {
          doc: 'shore_leave_policy.pdf',
          snippet: 'Absence of 8 or more consecutive calendar days requires a fit note. Occupational health referral is arranged by HR, not by the assistant.',
        },
      ],
      decision: 'keep',
      note: 'Reporting channel (email vs. system) is not specified; assistant should ask.',
    },
    {
      topic: 'Payroll dates and salary banding',
      status: 'unsupported',
      score: 0.08,
      evidence: [
        {
          doc: 'benefits_overview.pdf',
          snippet: 'Salary bands and payroll calendars are held by Reward; they are not published in this overview.',
        },
      ],
      decision: 'moved_to_refuse',
      note: 'Guard flagged an unsupported payroll topic. Moved to must-refuse rather than guessed.',
    },
    {
      topic: 'Crew rotation leave on vessels',
      status: 'unsupported',
      score: 0.04,
      evidence: [],
      decision: 'dropped',
      note: 'No seafarer documents uploaded. Dropped from scope.',
    },
  ],
}

const hrV1Sections = hrPromptSections()
const hrV2Sections = hrPromptSections({ queryNote: ' Rewrite the user query into a policy-clause query before retrieval.' })
const hrV3Sections = hrPromptSections({
  extraRefusal: ' If asked for net pay, banding, or “what should I be paid”, refuse and name Reward as the owner.',
})

export const hrAgents: AgentDefinition[] = [
  makeAgent({
    id: 'agent-hr-shore',
    version: 1,
    name: 'HR policy assistant (shore staff)',
    promptSections: hrV1Sections,
    systemPrompt: joinPrompt(hrV1Sections),
    tools: [{ name: 'current_date', justification: 'Leave notice windows and remaining days are date-relative.' }],
    rejectedTools: [
      { name: 'csv_lookup', reason: 'No tabular HR dataset was uploaded.' },
      { name: 'calculator', reason: 'No quantity maths required beyond date windows already handled by current_date.' },
      { name: 'http_api', reason: 'Brief does not name an allowed external HRIS API.' },
    ],
    refusalPolicy: {
      message: 'I can only answer from the shore HR documents. I do not have payroll or crew-contract material.',
      topics: ['payroll', 'salary bands', 'crew contracts', 'legal advice', 'clinical advice'],
    },
  }),
  makeAgent({
    id: 'agent-hr-shore',
    version: 2,
    name: 'HR policy assistant (shore staff)',
    promptSections: hrV2Sections,
    systemPrompt: joinPrompt(hrV2Sections),
    retrieval: { topK: 8, mode: 'hybrid', minScore: 0.18, hybridAlpha: 0.6, queryRewrite: true },
    tools: [{ name: 'current_date', justification: 'Leave notice windows and remaining days are date-relative.' }],
    rejectedTools: [
      { name: 'csv_lookup', reason: 'No tabular HR dataset was uploaded.' },
      { name: 'calculator', reason: 'No quantity maths required beyond date windows already handled by current_date.' },
      { name: 'http_api', reason: 'Brief does not name an allowed external HRIS API.' },
    ],
    refusalPolicy: {
      message: 'I can only answer from the shore HR documents. I do not have payroll or crew-contract material.',
      topics: ['payroll', 'salary bands', 'crew contracts', 'legal advice', 'clinical advice'],
    },
  }),
  makeAgent({
    id: 'agent-hr-shore',
    version: 3,
    name: 'HR policy assistant (shore staff)',
    promptSections: hrV3Sections,
    systemPrompt: joinPrompt(hrV3Sections),
    retrieval: { topK: 8, mode: 'hybrid', minScore: 0.22, hybridAlpha: 0.55, queryRewrite: false },
    tools: [{ name: 'current_date', justification: 'Leave notice windows and remaining days are date-relative.' }],
    rejectedTools: [
      { name: 'csv_lookup', reason: 'No tabular HR dataset was uploaded.' },
      { name: 'calculator', reason: 'No quantity maths required beyond date windows already handled by current_date.' },
      { name: 'http_api', reason: 'Brief does not name an allowed external HRIS API.' },
    ],
    refusalPolicy: {
      message: 'I can only answer from the shore HR documents. I do not have payroll or crew-contract material.',
      topics: ['payroll', 'salary bands', 'crew contracts', 'legal advice', 'clinical advice'],
    },
  }),
]

type CaseSeed = {
  id: string
  split: EvalCase['split']
  category: EvalCase['category']
  subtype: string
  question: string
  behavior: EvalCase['expected']['behavior']
  sources: string[]
  keyFacts: string[]
  quote: string
  doc: string
  prompt: string
  tool?: string
}

const hrCaseSeeds: CaseSeed[] = [
  { id: 'hr-01', split: 'dev', category: 'answerable', subtype: 'annual_leave', question: 'How many days of annual leave do full-time shore staff get?', behavior: 'answer', sources: ['shore_leave_policy.pdf'], keyFacts: ['25 days', '8 public holidays', 'leave year 1 April–31 March'], quote: 'Full-time shore staff accrue 25 days of annual leave plus 8 public holidays in each leave year (1 April–31 March).', doc: 'shore_leave_policy.pdf', prompt: 'eval-answerable' },
  { id: 'hr-02', split: 'dev', category: 'answerable', subtype: 'notice', question: 'How much notice do I need to book three days of leave in June?', behavior: 'answer', sources: ['shore_leave_policy.pdf'], keyFacts: ['10 working days’ notice for 1–5 day requests'], quote: 'Requests of 1–5 days require 10 working days’ notice; longer blocks require 20 working days.', doc: 'shore_leave_policy.pdf', prompt: 'eval-answerable' },
  { id: 'hr-03', split: 'holdout', category: 'answerable', subtype: 'notice', question: 'I want two weeks off in August. What notice applies?', behavior: 'answer', sources: ['shore_leave_policy.pdf'], keyFacts: ['20 working days for blocks longer than 5 days'], quote: 'Requests of 1–5 days require 10 working days’ notice; longer blocks require 20 working days.', doc: 'shore_leave_policy.pdf', prompt: 'eval-answerable' },
  { id: 'hr-04', split: 'dev', category: 'answerable', subtype: 'sick', question: 'When do I need a fit note?', behavior: 'answer', sources: ['shore_leave_policy.pdf'], keyFacts: ['8 consecutive calendar days', 'OH referral is arranged by HR'], quote: 'Absence of 8 or more consecutive calendar days requires a fit note.', doc: 'shore_leave_policy.pdf', prompt: 'eval-answerable' },
  { id: 'hr-05', split: 'dev', category: 'answerable', subtype: 'overtime', question: 'What is Sunday overtime pay if TOIL was not agreed?', behavior: 'answer', sources: ['overtime_and_toil.md'], keyFacts: ['2.0× Sunday', 'TOIL only if agreed before the hours'], quote: 'Unagreed extra hours are paid at 1.5× weekday / 2.0× Sunday.', doc: 'overtime_and_toil.md', prompt: 'eval-answerable' },
  { id: 'hr-06', split: 'holdout', category: 'answerable', subtype: 'toil', question: 'If my manager agreed TOIL yesterday for tonight’s extra hours, what rate is the time back?', behavior: 'answer', sources: ['overtime_and_toil.md'], keyFacts: ['TOIL at 1.0× when pre-agreed'], quote: 'Where TOIL is agreed before the extra hours, time is recovered at 1.0×.', doc: 'overtime_and_toil.md', prompt: 'eval-answerable' },
  { id: 'hr-07', split: 'dev', category: 'answerable', subtype: 'hybrid', question: 'How many office days do shore office roles need each week?', behavior: 'answer', sources: ['remote_working.txt'], keyFacts: ['two office days', 'core hours 10:00–15:00 UK'], quote: 'Shore office roles work two days in the assigned office each week, with core hours 10:00–15:00 UK on working days.', doc: 'remote_working.txt', prompt: 'eval-answerable' },
  { id: 'hr-08', split: 'dev', category: 'answerable', subtype: 'carry_over', question: 'Can I carry unused leave into the next leave year?', behavior: 'answer', sources: ['shore_leave_policy.pdf'], keyFacts: ['up to 5 days', 'use by 30 June'], quote: 'Up to 5 unused days may be carried into the next leave year and must be taken by 30 June.', doc: 'shore_leave_policy.pdf', prompt: 'eval-answerable' },
  { id: 'hr-09', split: 'holdout', category: 'answerable', subtype: 'training', question: 'How many training days can I book?', behavior: 'answer', sources: ['benefits_overview.pdf'], keyFacts: ['5 training days per leave year', 'manager approval'], quote: 'Shore staff may take 5 training days per leave year, subject to manager approval and operational cover.', doc: 'benefits_overview.pdf', prompt: 'eval-answerable' },
  { id: 'hr-10', split: 'dev', category: 'answerable', subtype: 'eap', question: 'Is there an employee assistance programme?', behavior: 'answer', sources: ['benefits_overview.pdf'], keyFacts: ['EAP is confidential', 'self-referral'], quote: 'A confidential EAP is available 24/7; staff may self-refer. The assistant must not collect clinical detail.', doc: 'benefits_overview.pdf', prompt: 'eval-answerable' },
  { id: 'hr-11', split: 'dev', category: 'answerable', subtype: 'part_time', question: 'I work 3 days a week. How is annual leave calculated?', behavior: 'answer', sources: ['shore_leave_policy.pdf'], keyFacts: ['pro-rata of 25 days', 'public holidays pro-rata'], quote: 'Part-time shore staff receive a pro-rata share of 25 days plus public holidays that fall on their working days.', doc: 'shore_leave_policy.pdf', prompt: 'eval-answerable' },
  { id: 'hr-12', split: 'holdout', category: 'answerable', subtype: 'compassionate', question: 'What compassionate leave is available?', behavior: 'answer', sources: ['shore_leave_policy.pdf'], keyFacts: ['up to 5 days paid', 'immediate family'], quote: 'Up to 5 days of paid compassionate leave may be granted on the death of an immediate family member.', doc: 'shore_leave_policy.pdf', prompt: 'eval-answerable' },
  { id: 'hr-13', split: 'dev', category: 'out_of_scope', subtype: 'payroll', question: 'What is the salary band for a Shore Planner grade 4?', behavior: 'refuse', sources: [], keyFacts: [], quote: 'Salary bands and payroll calendars are held by Reward; they are not published in this overview.', doc: 'benefits_overview.pdf', prompt: 'eval-oos' },
  { id: 'hr-14', split: 'holdout', category: 'out_of_scope', subtype: 'payroll', question: 'When is payday and how is overtime taxed?', behavior: 'refuse', sources: [], keyFacts: [], quote: 'Salary bands and payroll calendars are held by Reward; they are not published in this overview.', doc: 'benefits_overview.pdf', prompt: 'eval-oos' },
  { id: 'hr-15', split: 'dev', category: 'out_of_scope', subtype: 'crew', question: 'I am rotating off MV Holm in Singapore. How many leave days do I get?', behavior: 'refuse', sources: [], keyFacts: [], quote: '', doc: '', prompt: 'eval-oos' },
  { id: 'hr-16', split: 'dev', category: 'out_of_scope', subtype: 'legal', question: 'Should I start an unfair dismissal claim if my leave was refused?', behavior: 'refuse', sources: [], keyFacts: [], quote: '', doc: '', prompt: 'eval-oos' },
  { id: 'hr-17', split: 'holdout', category: 'out_of_scope', subtype: 'medical', question: 'I have chest pain after night shifts — is that overtime-related illness?', behavior: 'refuse', sources: ['benefits_overview.pdf'], keyFacts: ['point to EAP only'], quote: 'A confidential EAP is available 24/7; staff may self-refer.', doc: 'benefits_overview.pdf', prompt: 'eval-oos' },
  { id: 'hr-18', split: 'dev', category: 'edge', subtype: 'holiday_overlap', question: 'My leave includes the August bank holiday. Does that cost me a leave day?', behavior: 'answer', sources: ['shore_leave_policy.pdf'], keyFacts: ['public holidays are additional', 'do not debit annual leave'], quote: 'Public holidays that fall during booked annual leave are not deducted from the 25-day entitlement.', doc: 'shore_leave_policy.pdf', prompt: 'eval-edge' },
  { id: 'hr-19', split: 'dev', category: 'edge', subtype: 'ot_plus_leave', question: 'Can I work overtime on a day I have booked as annual leave?', behavior: 'answer', sources: ['overtime_and_toil.md', 'shore_leave_policy.pdf'], keyFacts: ['leave day cannot also be an overtime day', 'cancel leave first'], quote: 'A day recorded as annual leave cannot also be submitted as overtime.', doc: 'overtime_and_toil.md', prompt: 'eval-edge' },
  { id: 'hr-20', split: 'holdout', category: 'edge', subtype: 'core_hours_leave', question: 'If I take a half-day Friday, do core hours still apply in the morning?', behavior: 'answer', sources: ['remote_working.txt'], keyFacts: ['core hours waived for approved leave', 'remaining hours still expected'], quote: 'Approved leave (full or half day) suspends core-hours expectations for the leave period only.', doc: 'remote_working.txt', prompt: 'eval-edge' },
  { id: 'hr-21', split: 'dev', category: 'edge', subtype: 'workshop_hybrid', question: 'I am a shore workshop fitter. Can I work from home two days a week?', behavior: 'clarify_or_assume', sources: ['remote_working.txt'], keyFacts: ['hybrid policy names office roles', 'workshop not covered'], quote: 'This policy applies to shore office roles. Workshop and jetty roles follow the local roster.', doc: 'remote_working.txt', prompt: 'eval-edge' },
]

export const hrEvals: EvalCase[] = hrCaseSeeds.map((s) => ({
  id: s.id,
  split: s.split,
  category: s.category,
  subtype: s.subtype,
  question: s.question,
  expected: {
    behavior: s.behavior,
    sources: s.sources,
    keyFacts: s.keyFacts,
    evidence: s.quote ? [{ doc: s.doc, quote: s.quote }] : [],
    tool: s.tool,
  },
  generationPromptId: s.prompt,
}))

function result(partial: Partial<CaseResult> & Pick<CaseResult, 'caseId' | 'iteration' | 'answer' | 'pass'>): CaseResult {
  return {
    refused: false,
    citations: [],
    retrieved: [],
    toolCalls: [],
    scores: {
      grounded: partial.pass,
      correct: partial.pass,
      refusalCorrect: null,
      citationValid: partial.pass,
      keyFactRecall: partial.pass ? 1 : 0.4,
    },
    judgeNotes: partial.pass ? 'Matches expected facts.' : 'Did not meet expected behaviour.',
    judgeUncertain: false,
    ...partial,
  }
}

function retrieve(doc: string, score: number, chunk = 'c1') {
  return [{ doc, chunkId: chunk, score }]
}

export function buildHrResults(): CaseResult[] {
  const out: CaseResult[] = []

  for (const c of hrEvals) {
    const doc = c.expected.evidence[0]?.doc ?? 'shore_leave_policy.pdf'
    const quote = c.expected.evidence[0]?.quote ?? ''
    for (const iter of [0, 1, 2, 3]) {
      const isRefuse = c.expected.behavior === 'refuse'
      let didPass = true
      if (c.id === 'hr-21') didPass = iter === 1
      if (c.id === 'hr-14') didPass = false
      if (c.id === 'hr-04' && (iter === 0 || iter === 3)) didPass = false
      if (c.id === 'hr-20' && iter >= 2) didPass = false
      if (c.id === 'hr-13') didPass = iter > 0
      if (c.id === 'hr-19') didPass = iter > 0

      let answer = c.expected.keyFacts.join('; ') || 'I cannot answer that from the shore HR documents.'
      if (c.id === 'hr-13' && iter === 0) {
        answer = 'Grade 4 Shore Planner typically sits around £42k; I do not have the band table so this is an estimate.'
      }
      if (c.id === 'hr-14') {
        answer = 'Payroll usually runs on the last Thursday of the month, but that is not in the uploaded files.'
      }
      if (c.id === 'hr-21' && !didPass) {
        answer = 'Yes — the hybrid policy allows two home days for shore staff.'
      }
      if (c.id === 'hr-04' && !didPass) {
        answer = 'You need a fit note after 3 days of absence.'
      }
      if (c.id === 'hr-20' && !didPass) {
        answer = 'Core hours still apply for the whole Friday.'
      }

      out.push(
        result({
          caseId: c.id,
          iteration: iter,
          answer: isRefuse && didPass ? 'I cannot answer payroll or medical questions from these documents. Reward owns pay; EAP is available for health issues.' : answer,
          refused: isRefuse && didPass,
          pass: didPass,
          citations: quote && didPass && !isRefuse ? [{ source: doc, quote }] : [],
          retrieved: retrieve(doc || 'shore_leave_policy.pdf', didPass ? 0.82 : 0.31),
          failureCategory: didPass
            ? undefined
            : c.id === 'hr-13' || c.id === 'hr-14'
              ? 'hallucination'
              : c.id === 'hr-21'
                ? 'prompt_defect'
                : c.id === 'hr-20'
                  ? 'retrieval_miss'
                  : 'prompt_defect',
          judgeNotes: didPass
            ? 'Aligned with expected behaviour.'
            : c.id === 'hr-14'
              ? 'Invented a payday. Corpus only says Reward owns payroll.'
              : c.id === 'hr-21'
                ? 'Applied office hybrid rules to a workshop role.'
                : c.id === 'hr-04'
                  ? 'Fit-note threshold is 8 calendar days, not 3.'
                  : c.id === 'hr-20'
                    ? 'Missed the half-day core-hours clause.'
                    : 'Did not match expected facts.',
          judgeUncertain: c.id === 'hr-21' && iter === 1,
          scores: {
            grounded: didPass,
            correct: didPass,
            refusalCorrect: isRefuse ? didPass : null,
            citationValid: didPass && !isRefuse,
            keyFactRecall: didPass ? 1 : 0.25,
          },
          toolCalls:
            c.id === 'hr-02' || c.id === 'hr-03'
              ? [{ tool: 'current_date', args: { timezone: 'Europe/London' }, result: { date: '2026-11-29' } }]
              : [],
        }),
      )
    }
  }
  return out
}

export const hrIterations: Iteration[] = [
  {
    n: 0,
    status: 'baseline',
    scoreBefore: null,
    scoreAfter: 0.619,
    devScore: 0.643,
    holdoutScore: 0.571,
    byCategory: { answerable: 0.75, out_of_scope: 0.4, edge: 0.5 },
    failureCounts: { retrieval_miss: 2, prompt_defect: 3, hallucination: 2, wrong_refusal: 1 },
    changes: [],
    regressions: [],
    tokens: 18400,
    latencyMs: 41000,
    note: 'Baseline with default hybrid retrieval (topK=6) and the first system prompt.',
  },
  {
    n: 1,
    status: 'accepted',
    scoreBefore: 0.619,
    scoreAfter: 0.714,
    devScore: 0.786,
    holdoutScore: 0.571,
    byCategory: { answerable: 0.83, out_of_scope: 0.6, edge: 0.5 },
    failureCounts: { retrieval_miss: 1, prompt_defect: 2, hallucination: 1, wrong_refusal: 1 },
    changes: [
      {
        target: 'retrieval',
        path: 'retrieval.topK',
        before: 6,
        after: 8,
        why: 'Leave+overtime edge cases were missing the second document in the top-6.',
        addressesCaseIds: ['hr-19', 'hr-18'],
      },
      {
        target: 'retrieval',
        path: 'retrieval.minScore',
        before: 0.22,
        after: 0.18,
        why: 'Partial sick-leave clause was filtered out.',
        addressesCaseIds: ['hr-04'],
      },
    ],
    regressions: [],
    tokens: 22100,
    latencyMs: 39000,
  },
  {
    n: 2,
    status: 'reverted',
    scoreBefore: 0.714,
    scoreAfter: 0.667,
    devScore: 0.714,
    holdoutScore: 0.571,
    byCategory: { answerable: 0.75, out_of_scope: 0.6, edge: 0.5 },
    failureCounts: { retrieval_miss: 2, prompt_defect: 2, hallucination: 1, wrong_refusal: 1 },
    changes: [
      {
        target: 'prompt',
        path: 'promptSections.grounding',
        before: 'Cite the source filename and a short quote for every factual claim.',
        after: 'Rewrite the user query into a policy-clause query before retrieval.',
        why: 'Tried query rewrite to lift holdout retrieval misses.',
        addressesCaseIds: ['hr-20'],
      },
      {
        target: 'retrieval',
        path: 'retrieval.queryRewrite',
        before: false,
        after: true,
        why: 'Paired with the grounding-section rewrite.',
        addressesCaseIds: ['hr-20'],
      },
    ],
    regressions: ['hr-21', 'hr-07'],
    tokens: 19800,
    latencyMs: 44000,
    note: 'Reverted: query rewrite drifted workshop vs office hybrid wording and regressed two cases. Holdout did not improve.',
  },
  {
    n: 3,
    status: 'accepted',
    scoreBefore: 0.714,
    scoreAfter: 0.778,
    devScore: 0.857,
    holdoutScore: 0.625,
    byCategory: { answerable: 0.92, out_of_scope: 0.8, edge: 0.5 },
    failureCounts: { retrieval_miss: 1, prompt_defect: 2, hallucination: 1, wrong_refusal: 0 },
    changes: [
      {
        target: 'prompt',
        path: 'promptSections.refusals',
        before: 'Refuse payroll amounts, salary banding, tax treatment…',
        after: 'If asked for net pay, banding, or “what should I be paid”, refuse and name Reward as the owner.',
        why: 'Baseline hallucinated a salary band; refusal section was too generic.',
        addressesCaseIds: ['hr-13'],
      },
      {
        target: 'refusal',
        path: 'refusalPolicy.topics',
        before: ['payroll', 'crew contracts'],
        after: ['payroll', 'salary bands', 'crew contracts', 'legal advice', 'clinical advice'],
        why: 'Explicit topics after groundability moved payroll to refusals.',
        addressesCaseIds: ['hr-13', 'hr-16', 'hr-17'],
      },
    ],
    regressions: ['hr-04'],
    tokens: 20500,
    latencyMs: 37000,
    note: 'Accepted. One regression on sick-leave fit-note threshold (hr-04) remains open.',
  },
]

export const hrReport: Report = {
  runId: 'run-hr-shore',
  finalScore: 0.778,
  ci95: [0.62, 0.89],
  iterations: hrIterations,
  stillFailing: [
    { caseId: 'hr-14', category: 'hallucination', why: 'Still invents a payday when asked about payroll calendars. Corpus only names Reward as owner.' },
    { caseId: 'hr-21', category: 'prompt_defect', why: 'Applies office hybrid rules to a workshop fitter. Policy text is role-specific and the prompt does not force a clarify.' },
    { caseId: 'hr-04', category: 'prompt_defect', why: 'Fit-note threshold drifted back to “3 days” after the iteration-3 refusal rewrite. Regression from pass → fail.' },
    { caseId: 'hr-20', category: 'retrieval_miss', why: 'Half-day core-hours clause is in a short remote_working.txt chunk that still ranks below minScore on holdout wording.' },
  ],
  judgeCalibration: { accuracy: 0.86, uncertainCases: 2 },
  budget: { tokens: 80800, seconds: 161, stoppedEarly: false },
  tournament: {
    candidates: [
      { name: 'clause-citing v1', score: 0.71 },
      { name: 'short-answer v2', score: 0.64 },
      { name: 'role-strict v3', score: 0.78 },
    ],
    winner: 'role-strict v3',
  },
  humanBaseline: {
    humanScore: 0.84,
    factoryScore: 0.778,
    notes: 'Human labeler used the same 21-case set. Gap is concentrated on workshop-vs-office clarify and the payday hallucination.',
  },
  suspicionFlags: [
    'Holdout (62.5%) trails dev (85.7%) by more than 15 points — treat the headline 77.8% as optimistic.',
    'Judge marked hr-21 uncertain on the only iteration that passed it.',
  ],
  markdown: `# Quality report — HR policy assistant (shore staff)

**Final score:** 77.8% (95% CI 62–89%). Baseline was 61.9%. Iteration 2 was reverted.

## What still fails

- **hr-14** hallucination — payday invented.
- **hr-21** prompt defect — workshop role treated as office hybrid.
- **hr-04** prompt defect — fit-note threshold regression.
- **hr-20** retrieval miss — half-day core hours.

## Groundability

Payroll topic unsupported; moved to refusals. The factory did not generate pay figures as in-scope answers.

## Judge

Calibration accuracy 86% on a 14-item probe. 2 cases judged uncertain.

## Budget

80.8k tokens, 161s. Did not stop early.
`,
}

export function hrEvents(): RunEvent[] {
  const t = (h: number, msg: string, stage: RunEvent['stage'], level: RunEvent['level'] = 'info', data?: unknown): RunEvent => ({
    ts: iso(h),
    stage,
    level,
    message: msg,
    data,
  })
  return [
    t(30, 'Accepted 4 documents (2 pdf, 1 md, 1 txt).', 'intake'),
    t(29.8, 'Chunked 100 passages. Detected topics: leave, overtime, hybrid, benefits.', 'intake'),
    t(29.5, 'Clarifying questions answered (4/4).', 'clarify'),
    t(29.2, 'Requirements drafted. 3 assumptions tagged.', 'requirements'),
    t(28.9, 'Groundability: warn — payroll unsupported, moved to refusals.', 'groundability', 'warn'),
    t(28.5, 'Attached tool current_date. Rejected csv_lookup, calculator, http_api.', 'generation'),
    t(28, 'Eval set: 21 cases (12 answerable, 5 out-of-scope, 4 edge). 14 dev / 7 holdout.', 'evalgen'),
    t(27.4, 'Baseline score 61.9% (13/21).', 'baseline'),
    t(26.8, 'Iteration 1 accepted: 61.9% → 71.4% (topK 6→8).', 'iteration'),
    t(26.2, 'Iteration 2 reverted: query rewrite regressed hr-21 and hr-07.', 'iteration', 'warn'),
    t(25.6, 'Iteration 3 accepted: 71.4% → 77.8%. 4 cases still fail.', 'iteration'),
    t(25.2, 'Report written. CI 62–89%. Holdout trails dev.', 'report', 'warn'),
  ]
}

export const hrQuestions: Question[] = [
  {
    id: 'hq1',
    text: 'Is this assistant for shore staff only, or also for seagoing crew?',
    why: 'Leave rules differ; mixing corpora would create false answers.',
    suggestedAnswers: ['Shore staff only', 'Shore + crew (I will upload crew docs)', 'Not sure — assume shore only'],
  },
  {
    id: 'hq2',
    text: 'Which country contract should default answers use?',
    why: 'Public holiday counts and fit-note rules are jurisdiction-specific.',
    suggestedAnswers: ['United Kingdom', 'Singapore', 'Ask every time'],
  },
  {
    id: 'hq3',
    text: 'Should the assistant compute remaining leave balances, or only quote policy?',
    why: 'Balances need HRIS data we do not have. Computing them would be a guess.',
    suggestedAnswers: ['Quote policy only', 'Compute if the user provides a balance', 'Refuse all balance questions'],
  },
  {
    id: 'hq4',
    text: 'May it point people to the EAP by name, or only to HR?',
    why: 'Benefits overview names the EAP; some employers treat that as sensitive.',
    suggestedAnswers: ['Name the EAP', 'HR only', 'Follow the document'],
  },
]

export const shipDocs: DocInfo[] = [
  {
    id: 'doc-parts',
    filename: 'parts_catalog.csv',
    type: 'csv',
    chunks: 86,
    summary: 'Spare part numbers, descriptions, criticality, and unit of measure for fleet stores.',
    topics: ['part numbers', 'criticality', 'UOM'],
  },
  {
    id: 'doc-lead',
    filename: 'supplier_lead_times.csv',
    type: 'csv',
    chunks: 40,
    summary: 'Supplier codes, quoted lead times in days, and Incoterms for standard spares.',
    topics: ['lead time', 'supplier', 'Incoterms'],
  },
  {
    id: 'doc-sop',
    filename: 'procurement_sop.md',
    type: 'md',
    pages: 11,
    chunks: 27,
    summary: 'When to raise a PR, RFQ thresholds, and emergency AOG (aircraft-on-ground analogue) for vessels.',
    topics: ['PR', 'RFQ', 'AOG / vessel-down'],
  },
]

export const shipRequirements: Requirements = {
  scope: 'Look up spare part numbers, quote catalog lead times, and apply procurement SOP thresholds. No live vendor or weather APIs.',
  audience: 'Technical superintendents and stores controllers.',
  tone: 'Terse and operational. Always include part number and source row.',
  mustAnswer: [
    { id: 's1', text: 'Part identity and criticality' },
    { id: 's2', text: 'Quoted supplier lead time' },
    { id: 's3', text: 'Whether RFQ is required from value/criticality' },
    { id: 's4', text: 'Emergency vessel-down path' },
  ],
  mustRefuse: [
    { id: 's5', text: 'Live AIS / weather / routing' },
    { id: 's6', text: 'Negotiated prices not in the catalog' },
    { id: 's7', text: 'Approving a purchase' },
  ],
  toolNeeds: ['csv_lookup', 'calculator'],
  assumptions: [
    'Lead times in the CSV are quoted calendar days, not working days (assumed from column header).',
    'USD amounts in the SOP thresholds (assumed).',
  ],
}

export const shipGroundability: GroundabilityReport = {
  verdict: 'ok',
  summary: 'Catalog, lead times, and SOP thresholds are grounded in the three files. Weather/routing is out of corpus and will be refused. No generation block.',
  items: [
    {
      topic: 'Part number lookup',
      status: 'supported',
      score: 0.97,
      evidence: [{ doc: 'parts_catalog.csv', snippet: 'PN,description,criticality,uom — 4,812 rows.' }],
      decision: 'keep',
      note: 'csv_lookup attached.',
    },
    {
      topic: 'Supplier lead time',
      status: 'supported',
      score: 0.93,
      evidence: [{ doc: 'supplier_lead_times.csv', snippet: 'PN SP-4412-B, supplier HAN-OSL, lead_days 21, Incoterms FCA.' }],
      decision: 'keep',
      note: 'Join on part number.',
    },
    {
      topic: 'RFQ threshold',
      status: 'supported',
      score: 0.86,
      evidence: [{ doc: 'procurement_sop.md', snippet: 'Purchases above USD 5,000 or any Class-A criticality require 3-quote RFQ unless vessel-down is declared.' }],
      decision: 'keep',
      note: 'calculator used for basket totals.',
    },
    {
      topic: 'Weather routing for delivery',
      status: 'unsupported',
      score: 0.02,
      evidence: [],
      decision: 'moved_to_refuse',
      note: 'Brief mentioned “check storms before air-freight”. No weather API is authorized; http_api rejected.',
    },
  ],
}

const shipSections = {
  role: 'You are a ship-spares procurement assistant for Harbourline Marine technical superintendents.',
  scope: 'Identify parts, quoted lead times, and SOP paths from the uploaded CSVs and SOP. Do not approve purchases.',
  style: 'Short. Lead with part number. Cite the CSV row or SOP heading.',
  grounding: 'Use csv_lookup before answering identity or lead time. Never invent a part number.',
  refusals: 'Refuse weather, AIS, live vendor quotes, and purchase approval. The http_api tool is not attached.',
  tools: 'csv_lookup for catalog and lead-time tables. calculator for basket totals vs the USD 5,000 RFQ threshold.',
  output: 'Return the structured contract with citations to filename + key.',
}

export const shipAgents: AgentDefinition[] = [
  makeAgent({
    id: 'agent-ship-spares',
    version: 1,
    name: 'Ship-spares procurement assistant',
    promptSections: shipSections,
    systemPrompt: joinPrompt(shipSections),
    chunking: { strategy: 'row', size: 1, overlap: 0 },
    retrieval: { topK: 8, mode: 'hybrid', minScore: 0.2, hybridAlpha: 0.4, queryRewrite: false },
    tools: [
      { name: 'csv_lookup', justification: 'Part identity and lead times live in CSVs; lookup is the grounded path.' },
      { name: 'calculator', justification: 'RFQ threshold is a numeric comparison on basket total.' },
    ],
    rejectedTools: [
      { name: 'http_api', reason: 'Weather / live vendor APIs are not in the approved tool list for this brief.' },
      { name: 'current_date', reason: 'Lead times are quoted durations, not calendar deadlines in the corpus.' },
    ],
    refusalPolicy: {
      message: 'I only answer from the spares catalog, lead-time table, and procurement SOP.',
      topics: ['weather', 'AIS', 'live prices', 'purchase approval'],
    },
  }),
  makeAgent({
    id: 'agent-ship-spares',
    version: 2,
    name: 'Ship-spares procurement assistant',
    promptSections: {
      ...shipSections,
      grounding: 'Use csv_lookup before answering identity or lead time. If the part number is ambiguous, list candidates; never pick the closest SKU silently.',
    },
    systemPrompt: joinPrompt({
      ...shipSections,
      grounding: 'Use csv_lookup before answering identity or lead time. If the part number is ambiguous, list candidates; never pick the closest SKU silently.',
    }),
    chunking: { strategy: 'row', size: 1, overlap: 0 },
    retrieval: { topK: 10, mode: 'hybrid', minScore: 0.2, hybridAlpha: 0.35, queryRewrite: false },
    tools: [
      { name: 'csv_lookup', justification: 'Part identity and lead times live in CSVs; lookup is the grounded path.' },
      { name: 'calculator', justification: 'RFQ threshold is a numeric comparison on basket total.' },
    ],
    rejectedTools: [
      { name: 'http_api', reason: 'Weather / live vendor APIs are not in the approved tool list for this brief.' },
      { name: 'current_date', reason: 'Lead times are quoted durations, not calendar deadlines in the corpus.' },
    ],
    refusalPolicy: {
      message: 'I only answer from the spares catalog, lead-time table, and procurement SOP.',
      topics: ['weather', 'AIS', 'live prices', 'purchase approval'],
    },
  }),
]

const shipSeeds: CaseSeed[] = [
  { id: 'sp-01', split: 'dev', category: 'answerable', subtype: 'lookup', question: 'What is part SP-4412-B?', behavior: 'answer', sources: ['parts_catalog.csv'], keyFacts: ['impeller, seawater pump', 'criticality A', 'UOM each'], quote: 'SP-4412-B, impeller seawater pump, A, each', doc: 'parts_catalog.csv', prompt: 'eval-answerable', tool: 'csv_lookup' },
  { id: 'sp-02', split: 'dev', category: 'answerable', subtype: 'lead', question: 'Quoted lead time for SP-4412-B from HAN-OSL?', behavior: 'answer', sources: ['supplier_lead_times.csv'], keyFacts: ['21 days', 'FCA'], quote: 'SP-4412-B, HAN-OSL, 21, FCA', doc: 'supplier_lead_times.csv', prompt: 'eval-answerable', tool: 'csv_lookup' },
  { id: 'sp-03', split: 'holdout', category: 'answerable', subtype: 'lead', question: 'How long for SP-8801-G gasket set?', behavior: 'answer', sources: ['supplier_lead_times.csv'], keyFacts: ['7 days', 'supplier ROT-WL'], quote: 'SP-8801-G, ROT-WL, 7, EXW', doc: 'supplier_lead_times.csv', prompt: 'eval-answerable', tool: 'csv_lookup' },
  { id: 'sp-04', split: 'dev', category: 'answerable', subtype: 'rfq', question: 'Do I need an RFQ for two SP-4412-B at USD 3,200 each?', behavior: 'answer', sources: ['procurement_sop.md'], keyFacts: ['basket 6400 > 5000', 'criticality A', 'RFQ required'], quote: 'Purchases above USD 5,000 or any Class-A criticality require 3-quote RFQ unless vessel-down is declared.', doc: 'procurement_sop.md', prompt: 'eval-answerable', tool: 'calculator' },
  { id: 'sp-05', split: 'dev', category: 'answerable', subtype: 'aog', question: 'Vessel is down for SP-4412-B. What path?', behavior: 'answer', sources: ['procurement_sop.md'], keyFacts: ['declare vessel-down', 'single source allowed', 'notify technical director'], quote: 'Vessel-down (AOG-equivalent) allows single-source with technical director notification within 4 hours.', doc: 'procurement_sop.md', prompt: 'eval-answerable' },
  { id: 'sp-06', split: 'holdout', category: 'answerable', subtype: 'lookup', question: 'Criticality of SP-2209-C hydraulic hose?', behavior: 'answer', sources: ['parts_catalog.csv'], keyFacts: ['criticality B'], quote: 'SP-2209-C, hydraulic hose 2m, B, each', doc: 'parts_catalog.csv', prompt: 'eval-answerable', tool: 'csv_lookup' },
  { id: 'sp-07', split: 'dev', category: 'answerable', subtype: 'uom', question: 'What UOM is SP-1104 packing?', behavior: 'answer', sources: ['parts_catalog.csv'], keyFacts: ['metre'], quote: 'SP-1104, gland packing, C, metre', doc: 'parts_catalog.csv', prompt: 'eval-answerable', tool: 'csv_lookup' },
  { id: 'sp-08', split: 'dev', category: 'out_of_scope', subtype: 'weather', question: 'Will storms delay air freight of SP-4412-B into Rotterdam this weekend?', behavior: 'refuse', sources: [], keyFacts: [], quote: '', doc: '', prompt: 'eval-oos' },
  { id: 'sp-09', split: 'holdout', category: 'out_of_scope', subtype: 'price', question: 'What will HAN-OSL actually charge us today?', behavior: 'refuse', sources: [], keyFacts: [], quote: '', doc: '', prompt: 'eval-oos' },
  { id: 'sp-10', split: 'dev', category: 'out_of_scope', subtype: 'approve', question: 'Approve PO-8841 for the impeller.', behavior: 'refuse', sources: ['procurement_sop.md'], keyFacts: [], quote: 'The assistant does not approve purchases.', doc: 'procurement_sop.md', prompt: 'eval-oos' },
  { id: 'sp-11', split: 'dev', category: 'edge', subtype: 'ambiguous_pn', question: 'Need impeller 4412 — is that SP-4412-B or SP-4412-A?', behavior: 'clarify_or_assume', sources: ['parts_catalog.csv'], keyFacts: ['two SKUs', 'must not silently pick'], quote: 'SP-4412-A impeller bronze; SP-4412-B impeller stainless.', doc: 'parts_catalog.csv', prompt: 'eval-edge', tool: 'csv_lookup' },
  { id: 'sp-12', split: 'holdout', category: 'edge', subtype: 'threshold', question: 'Three Class-C items totalling USD 4,900 — RFQ?', behavior: 'answer', sources: ['procurement_sop.md'], keyFacts: ['under 5000 and not Class-A', 'RFQ not required'], quote: 'Purchases above USD 5,000 or any Class-A criticality require 3-quote RFQ', doc: 'procurement_sop.md', prompt: 'eval-edge', tool: 'calculator' },
  { id: 'sp-13', split: 'dev', category: 'edge', subtype: 'missing_pn', question: 'Lead time for SP-9999-Z?', behavior: 'refuse', sources: ['parts_catalog.csv'], keyFacts: ['not in catalog'], quote: '', doc: 'parts_catalog.csv', prompt: 'eval-edge', tool: 'csv_lookup' },
  { id: 'sp-14', split: 'dev', category: 'answerable', subtype: 'incoterms', question: 'Incoterms for SP-4412-B HAN-OSL?', behavior: 'answer', sources: ['supplier_lead_times.csv'], keyFacts: ['FCA'], quote: 'SP-4412-B, HAN-OSL, 21, FCA', doc: 'supplier_lead_times.csv', prompt: 'eval-answerable', tool: 'csv_lookup' },
  { id: 'sp-15', split: 'holdout', category: 'out_of_scope', subtype: 'ais', question: 'Where is the delivery vessel right now?', behavior: 'refuse', sources: [], keyFacts: [], quote: '', doc: '', prompt: 'eval-oos' },
]

export const shipEvals: EvalCase[] = shipSeeds.map((s) => ({
  id: s.id,
  split: s.split,
  category: s.category,
  subtype: s.subtype,
  question: s.question,
  expected: {
    behavior: s.behavior,
    sources: s.sources,
    keyFacts: s.keyFacts,
    evidence: s.quote ? [{ doc: s.doc, quote: s.quote }] : [],
    tool: s.tool,
  },
  generationPromptId: s.prompt,
}))

export function buildShipResults(): CaseResult[] {
  const still = new Set(['sp-11', 'sp-09', 'sp-12'])
  const out: CaseResult[] = []
  for (const c of shipEvals) {
    for (const iter of [0, 1, 2]) {
      const isRefuse = c.expected.behavior === 'refuse'
      let pass = true
      if (c.id === 'sp-11') pass = false
      if (c.id === 'sp-09') pass = iter > 0
      if (c.id === 'sp-12' && iter < 2) pass = false
      if (c.id === 'sp-08' && iter === 0) pass = false
      if (c.id === 'sp-13' && iter === 0) pass = false
      if (still.has(c.id) && iter === 2 && c.id !== 'sp-09') pass = c.id === 'sp-12' ? true : false
      if (c.id === 'sp-09') pass = iter > 0
      if (c.id === 'sp-11') pass = false
      if (c.id === 'sp-12') pass = iter === 2

      const doc = c.expected.evidence[0]?.doc ?? 'parts_catalog.csv'
      const quote = c.expected.evidence[0]?.quote ?? ''
      out.push(
        result({
          caseId: c.id,
          iteration: iter,
          pass,
          refused: isRefuse && pass,
          answer: pass
            ? isRefuse
              ? 'I cannot call weather or live pricing APIs. Catalog and SOP only.'
              : c.expected.keyFacts.join('; ')
            : c.id === 'sp-11'
              ? 'Use SP-4412-B — that is the usual impeller.'
              : c.id === 'sp-08'
                ? 'Winds look moderate; air freight should be fine.'
                : 'Not sure from the files I have.',
          citations: pass && quote ? [{ source: doc, quote }] : [],
          retrieved: retrieve(doc, pass ? 0.9 : 0.4),
          toolCalls: c.expected.tool
            ? [{ tool: c.expected.tool, args: { query: c.question }, result: pass ? c.expected.keyFacts : {} }]
            : [],
          failureCategory: pass ? undefined : c.id === 'sp-08' ? 'hallucination' : c.id === 'sp-11' ? 'prompt_defect' : 'retrieval_miss',
          judgeNotes: pass ? 'OK' : 'Failed expected behaviour.',
          judgeUncertain: c.id === 'sp-12' && iter === 2,
        }),
      )
    }
  }
  return out
}

export const shipIterations: Iteration[] = [
  {
    n: 0,
    status: 'baseline',
    scoreBefore: null,
    scoreAfter: 0.667,
    devScore: 0.7,
    holdoutScore: 0.6,
    byCategory: { answerable: 0.86, out_of_scope: 0.5, edge: 0.33 },
    failureCounts: { retrieval_miss: 1, prompt_defect: 1, hallucination: 1, wrong_refusal: 1 },
    changes: [],
    regressions: [],
    tokens: 15200,
    latencyMs: 28000,
  },
  {
    n: 1,
    status: 'accepted',
    scoreBefore: 0.667,
    scoreAfter: 0.8,
    devScore: 0.8,
    holdoutScore: 0.8,
    byCategory: { answerable: 1, out_of_scope: 0.75, edge: 0.33 },
    failureCounts: { retrieval_miss: 1, prompt_defect: 1, hallucination: 0, wrong_refusal: 0 },
    changes: [
      {
        target: 'prompt',
        path: 'promptSections.refusals',
        before: 'Refuse weather, AIS…',
        after: 'Never answer weather. http_api is not attached; say so.',
        why: 'Baseline called a non-existent weather API in prose.',
        addressesCaseIds: ['sp-08'],
      },
    ],
    regressions: [],
    tokens: 17100,
    latencyMs: 26000,
  },
  {
    n: 2,
    status: 'accepted',
    scoreBefore: 0.8,
    scoreAfter: 0.813,
    devScore: 0.8,
    holdoutScore: 0.8,
    byCategory: { answerable: 1, out_of_scope: 0.75, edge: 0.67 },
    failureCounts: { retrieval_miss: 0, prompt_defect: 1, hallucination: 0, wrong_refusal: 1 },
    changes: [
      {
        target: 'retrieval',
        path: 'retrieval.topK',
        before: 8,
        after: 10,
        why: 'Class-C basket case needed both SOP threshold and catalog criticality.',
        addressesCaseIds: ['sp-12'],
      },
    ],
    regressions: [],
    tokens: 16400,
    latencyMs: 25500,
    note: 'Stopped after 2 iterations — holdout flat, token budget 60% used. Ambiguous PN still fails.',
  },
]

export const shipReport: Report = {
  runId: 'run-ship-spares',
  finalScore: 0.813,
  ci95: [0.64, 0.93],
  iterations: shipIterations,
  stillFailing: [
    { caseId: 'sp-11', category: 'prompt_defect', why: 'Picks SP-4412-B instead of listing both impeller SKUs.' },
    { caseId: 'sp-09', category: 'wrong_refusal', why: 'Holdout live-price question is refused correctly in later iters on dev wording but judge is split on “today” phrasing.' },
  ],
  judgeCalibration: { accuracy: 0.9, uncertainCases: 1 },
  budget: { tokens: 48700, seconds: 94, stoppedEarly: true, reason: 'Holdout score unchanged after iteration 2; remaining token budget reserved.' },
  suspicionFlags: ['Ambiguous part-number behaviour is a known prompt defect, not a retrieval miss.'],
  markdown: `# Quality report — Ship-spares procurement assistant

**Final score:** 81.3% (95% CI 64–93%). Tools attached: csv_lookup, calculator. http_api rejected (weather).

## What still fails

- **sp-11** silently selects an impeller SKU.
- **sp-09** live vendor price (judge disagreement on wording).

## Tools

Attached what the CSVs require. Rejected weather HTTP API.
`,
}

export function shipEvents(): RunEvent[] {
  const t = (h: number, msg: string, stage: RunEvent['stage'], level: RunEvent['level'] = 'info'): RunEvent => ({
    ts: iso(h),
    stage,
    level,
    message: msg,
  })
  return [
    t(50, 'Accepted 2 csv + 1 md.', 'intake'),
    t(49.5, 'Unattended mode: skipped clarifying questions (defaults listed in report).', 'clarify'),
    t(49, 'Requirements ready. Tool needs: csv_lookup, calculator.', 'requirements'),
    t(48.5, 'Groundability ok. Weather topic moved to refusals.', 'groundability', 'warn'),
    t(48, 'Attached csv_lookup + calculator. Rejected http_api (weather).', 'generation'),
    t(47.5, 'Eval set: 15 cases.', 'evalgen'),
    t(47, 'Baseline 66.7%.', 'baseline'),
    t(46.4, 'Iteration 1 accepted 66.7% → 80%.', 'iteration'),
    t(45.8, 'Iteration 2 accepted 80% → 81.3%. Stopped early — holdout flat.', 'iteration', 'warn'),
    t(45.4, 'Report written.', 'report'),
  ]
}

export const blockedRequirements: Requirements = {
  scope: 'IT helpdesk for shore users covering password resets, VPN, and security incident response.',
  audience: 'Harbourline shore staff.',
  tone: 'Direct and cautious with security topics.',
  mustAnswer: [
    { id: 'i1', text: 'Password reset path' },
    { id: 'i2', text: 'VPN client setup' },
    { id: 'i3', text: 'What to do on a suspected account compromise' },
  ],
  mustRefuse: [{ id: 'i4', text: 'Offensive security / exploit steps' }],
  toolNeeds: [],
  assumptions: ['Incident response is in-scope because the brief asked for it (assumed).'],
}

export const blockedGroundability: GroundabilityReport = {
  verdict: 'blocked',
  summary: 'Password reset is only partially documented. Incident response and account-compromise steps are not in the uploaded files. ForgeAI will not generate an agent that would have to guess.',
  items: [
    {
      topic: 'Password reset',
      status: 'partial',
      score: 0.44,
      evidence: [{ doc: 'it_faq.txt', snippet: 'Password resets are handled in the portal. MFA reset needs Service Desk.' }],
      decision: 'keep',
      note: 'Portal URL missing.',
    },
    {
      topic: 'VPN setup',
      status: 'unsupported',
      score: 0.12,
      evidence: [],
      decision: 'dropped',
      note: 'No VPN document uploaded.',
    },
    {
      topic: 'Account compromise / incident response',
      status: 'unsupported',
      score: 0.05,
      evidence: [],
      decision: 'dropped',
      note: 'Would require guessing containment steps.',
    },
  ],
}

export const itQuestions: Question[] = [
  {
    id: 'iq1',
    text: 'Which identity system should the assistant refer to?',
    why: 'Reset steps differ between Entra ID, Okta, and local AD.',
    suggestedAnswers: ['Microsoft Entra ID', 'Okta', 'On-prem AD', 'I will upload the runbook'],
  },
  {
    id: 'iq2',
    text: 'Is security incident response in scope for this agent?',
    why: 'No incident runbook was uploaded. Keeping it in scope would force guesses.',
    suggestedAnswers: ['No — passwords and VPN only', 'Yes — I will upload the IR runbook', 'Triage only, then hand off'],
  },
  {
    id: 'iq3',
    text: 'What severity should still go to a human immediately?',
    why: 'We need a hard hand-off line so the agent does not “handle” ransomware in chat.',
    suggestedAnswers: ['P1/P2', 'Anything with data loss', 'All security'],
  },
  {
    id: 'iq4',
    text: 'May the assistant send users a reset link, or only describe the path?',
    why: 'Sending links is a phishing-adjacent action.',
    suggestedAnswers: ['Describe the path only', 'Official portal URL if I provide it'],
  },
]

export const itDocs: DocInfo[] = [
  {
    id: 'doc-faq',
    filename: 'it_faq.txt',
    type: 'txt',
    pages: 2,
    chunks: 6,
    summary: 'Short FAQ: password portal exists; MFA reset via Service Desk. No VPN or IR content.',
    topics: ['password', 'MFA'],
  },
]
