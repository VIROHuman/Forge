import fs from 'node:fs'
import path from 'node:path'
import { calculator } from './calculator.js'
import { csvLookup } from './csvLookup.js'
import { currentDate } from './currentDate.js'
import { httpApi } from './httpApi.js'

export const TOOL_DEFS = [
  {
    name: 'csv_lookup',
    description: 'Look up rows in an uploaded CSV by column/value contains.',
    argsSchema: {
      type: 'object',
      properties: {
        file: { type: 'string' },
        column: { type: 'string' },
        query: { type: 'string' },
        limit: { type: 'number' },
      },
      required: ['query'],
    },
  },
  {
    name: 'calculator',
    description: 'Evaluate a numeric expression. No variables, no eval.',
    argsSchema: {
      type: 'object',
      properties: { expression: { type: 'string' } },
      required: ['expression'],
    },
  },
  {
    name: 'http_api',
    description: 'GET a URL on the Open-Meteo allow-list only.',
    argsSchema: {
      type: 'object',
      properties: { url: { type: 'string' }, method: { type: 'string' } },
      required: ['url'],
    },
  },
  {
    name: 'current_date',
    description: 'Current calendar date in a timezone.',
    argsSchema: { type: 'object', properties: { timezone: { type: 'string' } } },
  },
] as const

export type ToolName = (typeof TOOL_DEFS)[number]['name']

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  ctx: { docsDir: string },
): Promise<unknown> {
  if (name === 'calculator') return calculator(String(args.expression ?? ''))
  if (name === 'csv_lookup') {
    return csvLookup(ctx.docsDir, {
      file: args.file as string | undefined,
      column: args.column as string | undefined,
      query: String(args.query ?? ''),
      limit: args.limit as number | undefined,
    })
  }
  if (name === 'http_api') return httpApi({ url: String(args.url ?? ''), method: args.method as string | undefined })
  if (name === 'current_date') return currentDate({ timezone: args.timezone as string | undefined })
  throw new Error(`Unknown tool ${name}`)
}

export function csvPresent(docsDir: string) {
  try {
    return fs.readdirSync(docsDir).some((f) => f.toLowerCase().endsWith('.csv'))
  } catch {
    return false
  }
}

export function hasCsv(files: string[]) {
  return files.some((f) => f.toLowerCase().endsWith('.csv') || path.extname(f).toLowerCase() === '.csv')
}
