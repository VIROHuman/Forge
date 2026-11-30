import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { writeJson, writeText, runDir } from '../artifacts.js'
import { LIMITS, ingestCaps } from '../config.js'
import { persistChunks } from '../db/store.js'
import { chunkText } from '../ingest/chunker.js'
import { parseFile, walkFiles } from '../ingest/parsers.js'
import { buildProgress } from '../progress.js'
import { emit, throwIfStopped } from '../events.js'
import { profileDoc } from '../ingest/profile.js'
import { generateJson } from '../llm/generateJson.js'
import type { RunBudget } from '../llm/budget.js'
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

export async function ingestFolder(rec: RunRecord, folder: string, _budget: RunBudget) {
  const caps = ingestCaps(rec.options.profile ?? 'review')
  const files = walkFiles(folder)
  const dest = path.join(runDir(rec.summary.id), 'docs')
  fs.mkdirSync(dest, { recursive: true })
  const chunks: Chunk[] = []
  const docs = []
  const seen = new Set<string>()
  rec.ingestionWarnings = rec.ingestionWarnings ?? []
  let done = 0
  let truncatedRun = false
  for (const f of files) {
    throwIfStopped(rec)
    done++
    buildProgress(rec, {
      currentActivity: `Parsing ${f.rel}`,
      stageProgress: { done, total: Math.max(files.length, 1), unit: 'docs' },
    })
    if (chunks.length >= caps.maxChunksPerRun) {
      truncatedRun = true
      rec.ingestionWarnings.push(`Stopped after ${caps.maxChunksPerRun} chunks (run cap). Remaining files skipped.`)
      emit(rec, 'intake', rec.ingestionWarnings.at(-1)!, 'warn')
      break
    }
    const stored = f.rel.replace(/[\\/]/g, '__')
    fs.copyFileSync(f.abs, path.join(dest, stored))
    const parsed = await parseFile(f.abs, stored, { maxPages: caps.maxPdfPages })
    if (parsed.unreadable || !parsed.text.trim()) {
      rec.ingestionWarnings.push(`${stored}: ${parsed.warnings.join('; ') || 'unreadable'}`)
      emit(rec, 'intake', rec.ingestionWarnings.at(-1)!, 'warn')
      const profile = profileDoc({ ...parsed, text: parsed.text || '(unreadable)' }, 0)
      docs.push(profile)
      continue
    }
    if (seen.has(parsed.hash)) {
      rec.ingestionWarnings.push(`${stored}: duplicate of another file, skipped`)
      emit(rec, 'intake', rec.ingestionWarnings.at(-1)!, 'warn')
      continue
    }
    seen.add(parsed.hash)
    if (parsed.warnings.length) rec.ingestionWarnings.push(...parsed.warnings.map((w) => `${stored}: ${w}`))
    let text = parsed.text
    if (text.length > caps.maxCharsPerDoc) {
      text = text.slice(0, caps.maxCharsPerDoc)
      rec.ingestionWarnings.push(`${stored}: truncated to ${caps.maxCharsPerDoc} characters`)
      emit(rec, 'intake', rec.ingestionWarnings.at(-1)!, 'warn')
    }
    let parts = chunkText(text, 800, 120)
    if (parts.length > caps.maxChunksPerDoc) {
      parts = parts.slice(0, caps.maxChunksPerDoc)
      rec.ingestionWarnings.push(`${stored}: kept first ${caps.maxChunksPerDoc} chunks`)
      emit(rec, 'intake', rec.ingestionWarnings.at(-1)!, 'warn')
    }
    const room = caps.maxChunksPerRun - chunks.length
    if (parts.length > room) {
      parts = parts.slice(0, room)
      truncatedRun = true
    }
    const profile = profileDoc({ ...parsed, text }, parts.length)
    for (let i = 0; i < parts.length; i++) {
      chunks.push({
        id: id('chk'),
        runId: rec.summary.id,
        docId: profile.id,
        filename: stored,
        text: parts[i],
        index: i,
        embedding: [],
      })
    }
    docs.push(profile)
  }
  if (truncatedRun && !rec.ingestionWarnings.some((w) => /run cap/.test(w))) {
    rec.ingestionWarnings.push(`Chunk run cap ${caps.maxChunksPerRun} reached. Retrieval uses BM25 first; embeddings run only on retrieved candidates.`)
    emit(rec, 'intake', rec.ingestionWarnings.at(-1)!, 'warn')
  }
  rec.docs = docs
  rec.chunks = chunks
  writeJson(rec.summary.id, 'doc_profiles.json', docs.map(({ text, ...rest }) => rest))
  writeText(rec.summary.id, 'ingestion_warnings.txt', (rec.ingestionWarnings ?? []).join('\n'))
  await persistChunks(rec.summary.id, chunks)
  emit(
    rec,
    'intake',
    `Parsed ${docs.length} documents, ${chunks.length} chunks. Embeddings deferred until retrieval.`,
    'info',
  )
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
