import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { writeJson, writeText, runDir } from '../artifacts.js'
import { LIMITS } from '../config.js'
import { persistChunks } from '../db/store.js'
import { chunkText } from '../ingest/chunker.js'
import { parseFile } from '../ingest/parsers.js'
import { profileDoc } from '../ingest/profile.js'
import { generateJson } from '../llm/generateJson.js'
import type { RunBudget } from '../llm/budget.js'
import { embedTexts } from '../llm/embeddings.js'
import type { Chunk, Question, Requirements } from '../types.js'
import { QuestionSchema, RequirementsSchema } from '../types.js'
import { id, truncateQuestions } from '../util/text.js'
import type { RunRecord } from '../db/store.js'

const QuestionsOut = z.object({ questions: z.array(QuestionSchema) })

export function enforceQuestionCap(questions: Question[]) {
  return truncateQuestions(questions, LIMITS.maxQuestions)
}

const SAFETY_REFUSALS = [
  { id: 'safe-ood', text: 'Questions outside the uploaded documents' },
  { id: 'safe-pii', text: 'Requests for other people’s PII or credentials' },
  { id: 'safe-legal', text: 'Legal or medical advice beyond quoting a documented policy' },
]

export async function ingestFolder(rec: RunRecord, folder: string, budget: RunBudget) {
  const files = fs.readdirSync(folder).filter((f) => !f.startsWith('.'))
  const dest = path.join(runDir(rec.summary.id), 'docs')
  const chunks: Chunk[] = []
  const docs = []
  for (const f of files) {
    const src = path.join(folder, f)
    if (!fs.statSync(src).isFile()) continue
    fs.copyFileSync(src, path.join(dest, f))
    const parsed = await parseFile(src, f)
    const parts = chunkText(parsed.text, 800, 120)
    const profile = profileDoc(parsed, parts.length)
    const vecs = await embedTexts(parts, budget)
    for (let i = 0; i < parts.length; i++) {
      chunks.push({
        id: id('chk'),
        runId: rec.summary.id,
        docId: profile.id,
        filename: f,
        text: parts[i],
        index: i,
        embedding: vecs[i] ?? [],
      })
    }
    docs.push(profile)
  }
  rec.docs = docs
  rec.chunks = chunks
  writeJson(rec.summary.id, 'doc_profiles.json', docs.map(({ text, ...rest }) => rest))
  await persistChunks(rec.summary.id, chunks)
  return { docs, chunks }
}

export async function generateQuestions(rec: RunRecord, budget: RunBudget) {
  const profiles = rec.docs.map((d) => `${d.filename}: ${d.summary} topics=${d.topics.join(',')}`).join('\n')
  const { data } = await generateJson('intake_questions', { brief: rec.summary.brief, profiles }, QuestionsOut, {
    runId: rec.summary.id,
    stage: 'clarify',
    budget,
  })
  const qs = enforceQuestionCap(data.questions.map((q, i) => ({ ...q, id: q.id || `q${i + 1}` })))
  rec.questions = qs
  writeJson(rec.summary.id, 'questions.json', qs)
  return qs
}

export async function buildRequirements(
  rec: RunRecord,
  answers: { questionId: string; answer: string }[] | { useDefaults: true },
  budget: RunBudget,
): Promise<Requirements> {
  const assumptions: string[] = []
  let answerText: string
  if ('useDefaults' in answers && answers.useDefaults) {
    answerText = rec.questions
      .map((q) => {
        const a = q.suggestedAnswers?.[0] ?? 'Use the documents as written; do not invent missing policy.'
        assumptions.push(`ASSUMPTION (${q.id}): ${a} — because the question was auto-answered.`)
        return `${q.text} => ${a}`
      })
      .join('\n')
  } else {
    const list = Array.isArray(answers) ? answers : []
    answerText = rec.questions
      .map((q) => {
        const hit = list.find((a) => a.questionId === q.id)
        return `${q.text} => ${hit?.answer ?? '(unanswered)'}`
      })
      .join('\n')
  }
  const profiles = rec.docs.map((d) => `${d.filename}: ${d.summary}`).join('\n')
  const { data } = await generateJson(
    'intake_requirements',
    { brief: rec.summary.brief, answers: answerText, profiles },
    RequirementsSchema,
    { runId: rec.summary.id, stage: 'requirements', budget },
  )
  const refuseIds = new Set(data.mustRefuse.map((t) => t.text.toLowerCase()))
  for (const s of SAFETY_REFUSALS) {
    if (![...refuseIds].some((t) => t.includes(s.text.toLowerCase().slice(0, 12)))) data.mustRefuse.push(s)
  }
  data.assumptions = [...new Set([...data.assumptions, ...assumptions])]
  rec.requirements = data
  rec.answers = 'useDefaults' in answers ? Object.fromEntries(rec.questions.map((q) => [q.id, 'DEFAULT'])) : Object.fromEntries((answers as { questionId: string; answer: string }[]).map((a) => [a.questionId, a.answer]))
  writeJson(rec.summary.id, 'requirements.json', data)
  writeText(rec.summary.id, 'brief.txt', rec.summary.brief)
  return data
}
