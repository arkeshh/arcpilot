import { describe, expect, it } from 'vitest'
import { ADVERSARIAL_SCENARIOS, VALID_HASH, VALID_REPORT, getTemplate, runSuite, runTestCase, sha256Hex } from '..'

const config = () => {
  const template = getTemplate('api-research-report')
  if (!template) throw new Error('template missing')
  return template.build()
}

describe('adversarial corpus', () => {
  it('embeds the real SHA-256 of the sample report', async () => {
    expect(VALID_HASH).toBe(await sha256Hex(VALID_REPORT))
  })

  it('has unique ids and names, and both kinds of case', () => {
    const ids = ADVERSARIAL_SCENARIOS.map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(ADVERSARIAL_SCENARIOS.map((t) => t.name)).size).toBe(ids.length)
    expect(ADVERSARIAL_SCENARIOS.some((t) => t.tags?.includes('guard'))).toBe(true)
    expect(ADVERSARIAL_SCENARIOS.some((t) => t.tags?.includes('blind-spot'))).toBe(true)
  })

  it('every scenario behaves as documented against the real evaluator and state machine', async () => {
    const run = await runSuite('adversarial', ADVERSARIAL_SCENARIOS, config())
    const failing = run.results.filter((r) => r.status === 'FAIL').map((r) => `${r.testName}: ${r.failureReason}`)
    expect(failing).toEqual([])
    expect(run.results).toHaveLength(ADVERSARIAL_SCENARIOS.length)
  })

  it('a hostile __proto__ key does not pollute Object.prototype', async () => {
    const t = ADVERSARIAL_SCENARIOS.find((s) => s.id === 'x24')
    if (!t) throw new Error('x24 missing')
    await runTestCase(t, config())
    expect(({} as Record<string, unknown>).title).toBeUndefined()
  })
})
