import { describe, expect, it } from 'vitest'
import { formatChain, parseLlmModelsJson, parseModelList, parseModelRef, rotateChain } from '../llm/modelRef.js'
import { isTransientLlmError } from '../llm/client.js'

describe('model refs', () => {
  it('parses gemini and deepseek aliases', () => {
    expect(parseModelRef('gemini:flash-lite')).toMatchObject({ provider: 'gemini', id: 'gemini-3.1-flash-lite' })
    expect(parseModelRef('deepseek:deepseek-flash')).toMatchObject({ provider: 'deepseek', id: 'deepseek-flash' })
    expect(parseModelRef('deepseek:chat').id).toBe('deepseek-flash')
    expect(parseModelRef('deepseek:flash').id).toBe('deepseek-flash')
    expect(parseModelRef('gemini-3.1-flash-lite').provider).toBe('gemini')
  })

  it('parses comma lists and LLM_MODELS json', () => {
    const list = parseModelList('gemini:flash-lite,deepseek:deepseek-flash', 'gemini-3.1-flash-lite')
    expect(list).toHaveLength(2)
    expect(formatChain(list)).toContain('deepseek:deepseek-flash')
    const json = parseLlmModelsJson(
      JSON.stringify({
        gen: ['gemini:flash-lite', 'deepseek:deepseek-flash'],
        judge: ['deepseek:deepseek-flash'],
        embed: ['gemini:embedding-2'],
      }),
    )
    expect(json?.judge?.[0].id).toBe('deepseek-flash')
    expect(json?.embed?.[0].provider).toBe('gemini')
  })

  it('rotates the chain so a failed primary is followed by the next model', () => {
    const chain = parseModelList('gemini:flash-lite,deepseek:deepseek-flash', 'x')
    const rotated = rotateChain(chain, 'deepseek:deepseek-flash')
    expect(rotated[0].provider).toBe('deepseek')
    expect(rotated[1].provider).toBe('gemini')
  })
})

describe('transient llm errors', () => {
  it('treats surge and 503 as retryable, not auth failures', () => {
    expect(isTransientLlmError(new Error('fetch failed'))).toBe(true)
    expect(isTransientLlmError(new Error('Gemini chat 503: UNAVAILABLE high demand'))).toBe(true)
    expect(isTransientLlmError(new Error('All models failed (x). gemini: 429'))).toBe(true)
    expect(isTransientLlmError(new Error('Gemini chat 400: INVALID_ARGUMENT'))).toBe(false)
    expect(isTransientLlmError(new Error('DeepSeek chat 401: Authentication Fails'))).toBe(false)
  })
})
