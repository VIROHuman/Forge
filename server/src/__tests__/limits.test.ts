import { describe, expect, it } from 'vitest'
import { LIMITS } from '../config.js'
import { enforceQuestionCap } from '../stages/intake.js'
import { MAX_ITERS } from '../stages/optimizer.js'

describe('hard caps', () => {
  it('truncates questions to 5', () => {
    const qs = Array.from({ length: 9 }, (_, i) => ({ id: `q${i}`, text: `Q${i}`, why: 'w' }))
    expect(enforceQuestionCap(qs)).toHaveLength(5)
    expect(LIMITS.maxQuestions).toBe(5)
  })
  it('iteration cap is 3', () => {
    expect(MAX_ITERS).toBe(3)
  })
})
