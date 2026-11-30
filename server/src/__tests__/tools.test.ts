import { describe, expect, it } from 'vitest'
import { calculator } from '../tools/calculator.js'
import { assertAllowedUrl } from '../tools/httpApi.js'
import { selectTools } from '../tools/gates.js'
import type { Requirements } from '../types.js'

const baseReq = (over: Partial<Requirements> = {}): Requirements => ({
  scope: 'HR leave',
  audience: 'shore staff',
  tone: 'plain',
  mustAnswer: [{ id: 't1', text: 'annual leave entitlement' }],
  mustRefuse: [{ id: 'r1', text: 'payroll' }],
  toolNeeds: [],
  assumptions: [],
  ...over,
})

describe('calculator safety', () => {
  it('evaluates arithmetic', () => {
    expect(calculator('2+3*4').result).toBe(14)
    expect(calculator('(3200*2)').result).toBe(6400)
  })
  it('rejects identifiers and eval payloads', () => {
    expect(() => calculator('process.exit(1)')).toThrow()
    expect(() => calculator('require("fs")')).toThrow()
  })
})

describe('http allow-list', () => {
  it('allows open-meteo https', () => {
    expect(assertAllowedUrl('https://api.open-meteo.com/v1/forecast?latitude=1').hostname).toBe('api.open-meteo.com')
  })
  it('rejects other hosts', () => {
    expect(() => assertAllowedUrl('https://example.com/')).toThrow()
    expect(() => assertAllowedUrl('http://api.open-meteo.com/')).toThrow()
  })
})

describe('tool selection gates', () => {
  it('HR brief does not attach weather http_api', () => {
    const r = selectTools({
      brief: 'HR policy assistant for shore staff leave and overtime. Refuse payroll.',
      requirements: baseReq(),
      filenames: ['leave.md'],
      llmProposed: [{ name: 'http_api', justification: 'weather is useful' }],
      necessity: ['http_api'],
    })
    expect(r.attached.find((t) => t.name === 'http_api')).toBeUndefined()
    expect(r.rejected.some((t) => t.name === 'http_api')).toBe(true)
  })
  it('procurement with CSV attaches csv_lookup + calculator, not http_api', () => {
    const r = selectTools({
      brief: 'Look up spare part numbers and calculate RFQ thresholds. Do not call weather APIs.',
      requirements: baseReq({
        scope: 'spares catalogue',
        mustAnswer: [
          { id: 't1', text: 'part lookup in csv' },
          { id: 't2', text: 'basket total vs threshold' },
        ],
        toolNeeds: ['csv_lookup', 'calculator'],
      }),
      filenames: ['parts_catalog.csv', 'sop.md'],
      llmProposed: [
        { name: 'csv_lookup', justification: 'catalog' },
        { name: 'calculator', justification: 'threshold' },
        { name: 'http_api', justification: 'storms' },
      ],
      necessity: ['csv_lookup', 'calculator'],
    })
    expect(r.attached.map((t) => t.name).sort()).toEqual(['calculator', 'csv_lookup'])
    expect(r.rejected.some((t) => t.name === 'http_api')).toBe(true)
  })
})
