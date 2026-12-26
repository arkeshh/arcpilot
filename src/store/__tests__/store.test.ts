// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

async function freshStore(saved?: string) {
  vi.resetModules()
  localStorage.clear()
  if (saved !== undefined) localStorage.setItem('arcpilot:v1', saved)
  return import('../store')
}

describe('persistence robustness', () => {
  beforeEach(() => localStorage.clear())

  it('seeds a sample evaluator on a fresh browser', async () => {
    const { getState, SAMPLE_CONFIG_ID } = await freshStore()
    expect(getState().configs.map((c) => c.id)).toEqual([SAMPLE_CONFIG_ID])
    expect(getState().runs).toEqual([])
  })

  for (const [name, bad] of [['not JSON', '{{{'], ['wrong types', '{"configs":"x","runs":5}'], ['null', 'null'], ['empty configs', '{"configs":[]}']] as const) {
    it(`falls back to the seed when storage is ${name}`, async () => {
      const { getState } = await freshStore(bad)
      expect(getState().configs.length).toBe(1)
    })
  }

  it('repairs individual bad fields instead of crashing', async () => {
    const seedState = (await freshStore()).getState()
    const { getState } = await freshStore(JSON.stringify({ ...seedState, runs: 'oops', evidence: { a: 1 }, theme: 'neon', activeConfigId: 'missing' }))
    const s = getState()
    expect(s.runs).toEqual([])
    expect(s.evidence).toEqual([])
    expect(s.theme).toBe('dark')
    expect(s.activeConfigId).toBe(s.configs[0].id)
  })

  it('keeps valid saved data across a reload', async () => {
    const first = await freshStore()
    await first.actions.duplicateConfig(first.SAMPLE_CONFIG_ID)
    const saved = localStorage.getItem('arcpilot:v1') ?? ''
    const second = await freshStore(saved)
    expect(second.getState().configs.length).toBe(2)
  })
})
