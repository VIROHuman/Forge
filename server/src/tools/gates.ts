import type { Requirements } from '../types.js'

const TOOLS = ['csv_lookup', 'calculator', 'http_api', 'current_date'] as const
export type ToolId = (typeof TOOLS)[number]

export function mentionsWeather(text: string) {
  if (/\b(do not|don't|never|no)\b[\s\S]{0,40}\b(weather|forecast|open-?meteo|storm)\b/i.test(text)) return false
  return /\b(weather|forecast|open-?meteo|temperature|wind speed|storm)\b/i.test(text)
}

export function selectTools(opts: {
  brief: string
  requirements: Requirements
  filenames: string[]
  llmProposed: { name: string; justification: string }[]
  necessity: string[]
}): { attached: { name: string; justification: string }[]; rejected: { name: string; reason: string }[] } {
  const blob = `${opts.brief}\n${opts.requirements.scope}\n${opts.requirements.toolNeeds.join(' ')}\n${opts.requirements.mustAnswer.map((t) => t.text).join(' ')}`
  const hasCsv = opts.filenames.some((f) => f.toLowerCase().endsWith('.csv'))
  const need = new Set([...opts.requirements.toolNeeds, ...opts.necessity, ...opts.llmProposed.map((p) => p.name)])
  const attached: { name: string; justification: string }[] = []
  const rejected: { name: string; reason: string }[] = []

  for (const name of TOOLS) {
    const proposed = opts.llmProposed.find((p) => p.name === name)
    const cited = opts.requirements.toolNeeds.includes(name) || new RegExp(name.replace('_', '[_ ]')).test(blob)
    const necessary = opts.necessity.includes(name)

    if (name === 'csv_lookup') {
      if (!hasCsv) {
        rejected.push({ name, reason: 'No CSV in the folder.' })
        continue
      }
      if (!cited && !necessary && !/catalog|lookup|part|table|spreadsheet/i.test(blob)) {
        rejected.push({ name, reason: 'No requirement cites a tabular lookup.' })
        continue
      }
    }
    if (name === 'http_api') {
      if (!mentionsWeather(opts.brief) && !mentionsWeather(blob)) {
        rejected.push({ name, reason: 'Brief does not mention weather/forecast/live external data.' })
        continue
      }
    }
    if (name === 'calculator') {
      if (!cited && !necessary && !/calculat|threshold|total|pro-?rata|quantity/i.test(blob)) {
        rejected.push({ name, reason: 'No must-answer topic requires arithmetic.' })
        continue
      }
    }
    if (name === 'current_date') {
      if (!cited && !necessary && !/today|deadline|notice|as of|leave year/i.test(blob)) {
        rejected.push({ name, reason: 'No date-relative requirement.' })
        continue
      }
    }

    if (!necessary && !opts.requirements.toolNeeds.includes(name) && !proposed) {
      rejected.push({ name, reason: 'Necessity pass did not identify a must-answer topic that needs this tool.' })
      continue
    }

    attached.push({
      name,
      justification: proposed?.justification ?? `Required by ${name} need in the brief/requirements.`,
    })
  }

  const seen = new Set(attached.map((a) => a.name).concat(rejected.map((r) => r.name)))
  for (const p of opts.llmProposed) {
    if (!seen.has(p.name) && !TOOLS.includes(p.name as ToolId)) {
      rejected.push({ name: p.name, reason: 'Not in the factory registry.' })
    }
  }
  return { attached, rejected }
}
