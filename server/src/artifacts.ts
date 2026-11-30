import fs from 'node:fs'
import path from 'node:path'
import { config, ensureDir } from './config.js'

export function runDir(runId: string) {
  const dir = path.join(config.artifactsDir, runId)
  ensureDir(dir)
  ensureDir(path.join(dir, 'docs'))
  ensureDir(path.join(dir, 'iterations'))
  ensureDir(path.join(dir, 'case_results'))
  return dir
}

export function writeJson(runId: string, rel: string, data: unknown) {
  const p = path.join(runDir(runId), rel)
  ensureDir(path.dirname(p))
  fs.writeFileSync(p, JSON.stringify(data, null, 2))
}

export function writeText(runId: string, rel: string, data: string) {
  const p = path.join(runDir(runId), rel)
  ensureDir(path.dirname(p))
  fs.writeFileSync(p, data)
}

export function appendJsonl(runId: string, rel: string, row: unknown) {
  const p = path.join(runDir(runId), rel)
  ensureDir(path.dirname(p))
  fs.appendFileSync(p, JSON.stringify(row) + '\n')
}

export function readJson<T>(runId: string, rel: string): T {
  return JSON.parse(fs.readFileSync(path.join(runDir(runId), rel), 'utf8')) as T
}
