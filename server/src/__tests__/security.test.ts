import { describe, expect, it, beforeAll } from 'vitest'
import request from 'supertest'
import { createApp } from '../app.js'
import { createQueuedRun } from '../orchestrator.js'
import { getRun } from '../db/store.js'
import { redactString, redactValue } from '../log.js'
import { assertAllowedUrl } from '../security/ssrf.js'
import { isPrivateHostname } from '../security/ssrf.js'
import { safeStoredName, validateUpload } from '../security/upload.js'
import { config } from '../config.js'

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
let app: ReturnType<typeof createApp>

beforeAll(() => {
  app = createApp({ seed: true })
})

describe('API security', () => {
  it('rate-limits LLM spend routes', async () => {
    const agent = request.agent(app)
    let last = 200
    for (let i = 0; i < config.rateLimitLlmMax + 2; i++) {
      const res = await agent
        .post('/api/runs')
        .set('X-Client-Id', A)
        .field('brief', 'short')
      last = res.status
      if (res.status === 429) {
        expect(res.body.error.code).toBe('rate_limited')
        expect(res.headers['retry-after']).toBeTruthy()
        return
      }
    }
    expect(last).toBe(429)
  })

  it('rejects oversize and wrong-type uploads', async () => {
    const exe = await request(app)
      .post('/api/runs')
      .set('X-Client-Id', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
      .field('brief', 'A reasonably long brief for an agent factory run.')
      .attach('files[]', Buffer.from('MZ'), 'payload.exe')
    expect(exe.status).toBe(400)
    expect(() => validateUpload({ originalname: 'x.exe', buffer: Buffer.from('MZ') })).toThrow()
    expect(() => validateUpload({ originalname: 'x.pdf', buffer: Buffer.from('not-a-pdf') })).toThrow()
  })

  it('neutralizes path-traversal filenames', () => {
    for (const raw of ['..\\..\\etc\\passwd.txt', '../../etc/passwd.txt', '..\\..\\etc\\passwd.txt']) {
      const name = safeStoredName(raw)
      expect(name).not.toMatch(/\.\./)
      expect(name).not.toMatch(/[/\\]/)
      expect(name.endsWith('.txt')).toBe(true)
    }
  })

  it('returns 404 for another client run', async () => {
    const runId = createQueuedRun({
      brief: 'Shore staff leave assistant with citations from uploaded policy documents.',
      files: [{ originalname: 'p.md', buffer: Buffer.from('# leave\nStaff get 25 days.') }],
      options: {
        unattended: true,
        humanCheckpoint: false,
        tournament: false,
        budgetTokens: 1000,
        budgetSeconds: 30,
      },
      clientId: A,
    })
    const res = await request(app).get(`/api/runs/${runId}`).set('X-Client-Id', B)
    expect(res.status).toBe(404)
    expect(res.body.error).toBeTruthy()
    expect(JSON.stringify(res.body)).not.toMatch(/stack/i)
  })

  it('rejects mutations on demo runs', async () => {
    const res = await request(app).post('/api/runs/run-hr-shore/cancel').set('X-Client-Id', A)
    expect([403, 404]).toContain(res.status)
    if (res.status === 403) expect(res.body.error.code).toBe('demo_readonly')
  })

  it('clamps budgets', () => {
    const runId = createQueuedRun({
      brief: 'Budget clamp test agent for shore staff leave questions with citations.',
      files: [{ originalname: 'p.md', buffer: Buffer.from('# a') }],
      options: {
        unattended: true,
        humanCheckpoint: false,
        tournament: false,
        budgetTokens: 9_999_999,
        budgetSeconds: 9_999_999,
      },
      clientId: A,
    })
    const rec = getRun(runId)
    expect(rec.options.budgetTokens).toBeLessThanOrEqual(config.maxBudgetTokens)
    expect(rec.options.budgetSeconds).toBeLessThanOrEqual(config.maxBudgetSeconds)
  })

  it('rejects unknown CORS origin', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example')
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('cors')
  })

  it('malformed JSON body returns 400 without a stack', async () => {
    const res = await request(app)
      .post('/api/runs/run-hr-shore/answers')
      .set('X-Client-Id', A)
      .set('Content-Type', 'application/json')
      .send('{not json')
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(JSON.stringify(res.body)).not.toMatch(/at Object/)
    expect(res.body.stack).toBeUndefined()
  })

  it('redacts secrets from logs', () => {
    expect(redactString('LLM_API_KEY=sk-secretvalue')).toContain('[redacted]')
    expect(redactString('authorization: Bearer supersecretvalue')).toContain('[redacted]')
    const obj = redactValue({ DATABASE_URL: 'secret-connection-string', LLM_API_KEY: 'abc' }) as Record<string, string>
    expect(obj.DATABASE_URL).toBe('[redacted]')
    expect(obj.LLM_API_KEY).toBe('[redacted]')
  })

  it('http_api blocks non-allow-listed hosts and private IPs', () => {
    expect(() => assertAllowedUrl('https://evil.example/x')).toThrow()
    expect(() => assertAllowedUrl('http://api.open-meteo.com/v1')).toThrow()
    expect(isPrivateHostname('127.0.0.1')).toBe(true)
    expect(isPrivateHostname('10.0.0.5')).toBe(true)
    expect(() => assertAllowedUrl('https://127.0.0.1/')).toThrow()
  })
})
