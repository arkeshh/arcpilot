import { describe, expect, it } from 'vitest'
import { CONFORMANCE_CASES, applyAction, runConformance, type JobSnapshot } from '@/engine'

const draft = { strictExpiry: true, profile: 'draft' as const }
const reference = { strictExpiry: true, profile: 'arc-reference' as const }

const job = (over: Partial<JobSnapshot> = {}): JobSnapshot => ({
  id: 'j', client: '0x1111111111111111111111111111111111111111', provider: '0x2222222222222222222222222222222222222222',
  evaluator: '0x3333333333333333333333333333333333333333', state: 'Open', budget: '0', createdAt: 0, expiredAt: 1000,
  hook: '0x0000000000000000000000000000000000000000', ...over,
})

describe('conformance cases pass under both model profiles', () => {
  it('draft profile', () => {
    expect(runConformance(CONFORMANCE_CASES, draft).filter((r) => r.status === 'FAIL')).toEqual([])
  })
  it('arc-reference profile', () => {
    expect(runConformance(CONFORMANCE_CASES, reference).filter((r) => r.status === 'FAIL')).toEqual([])
  })
  it('the profiles genuinely differ on the documented cases', () => {
    const differing = CONFORMANCE_CASES.filter((c) => c.referenceExpect && JSON.stringify(c.referenceExpect) !== JSON.stringify(c.expect))
    expect(differing.length).toBeGreaterThanOrEqual(5)
  })
})

/**
 * Each case below restates an outcome observed by running the real reference bytecode on a local fork
 * (scripts/qa/fork-conformance.ts, docs/qa/fork-results.json). If the model drifts from those observations, these fail.
 */
describe('arc-reference profile matches the behaviours observed on the fork', () => {
  it('D3: setBudget is provider-only', () => {
    expect(applyAction(job(), 'setBudget', ['client'], 10, { amount: '5' }, reference)).toMatchObject({ ok: false, code: 'unauthorized' })
    expect(applyAction(job(), 'setBudget', ['provider'], 10, { amount: '5' }, reference).ok).toBe(true)
    expect(applyAction(job(), 'setBudget', ['client'], 10, { amount: '5' }, draft).ok).toBe(true)
  })
  it('D4: fund accepts a zero budget and submit works from Open when the budget is zero', () => {
    expect(applyAction(job(), 'fund', ['client'], 10, {}, reference).ok).toBe(true)
    expect(applyAction(job(), 'fund', ['client'], 10, {}, draft)).toMatchObject({ ok: false, code: 'zero_budget' })
    const sub = applyAction(job(), 'submit', ['provider'], 10, {}, reference)
    expect(sub.ok && sub.job.state).toBe('Submitted')
    expect(applyAction(job({ budget: '5' }), 'submit', ['provider'], 10, {}, reference).ok).toBe(false)
  })
  it('D5: submit and complete work after expiry; fund does not; claimRefund needs expiry', () => {
    expect(applyAction(job({ state: 'Funded' }), 'submit', ['provider'], 2000, {}, reference).ok).toBe(true)
    expect(applyAction(job({ state: 'Submitted' }), 'complete', ['evaluator'], 2000, {}, reference).ok).toBe(true)
    expect(applyAction(job({ state: 'Submitted' }), 'complete', ['evaluator'], 2000, {}, draft)).toMatchObject({ ok: false, code: 'expired' })
    expect(applyAction(job({ budget: '5' }), 'fund', ['client'], 2000, {}, reference)).toMatchObject({ ok: false, code: 'expired' })
    expect(applyAction(job({ state: 'Funded' }), 'claimRefund', ['stranger'], 500, {}, reference).ok).toBe(false)
    expect(applyAction(job({ state: 'Funded' }), 'claimRefund', ['stranger'], 2000, {}, reference).ok).toBe(true)
  })
  it('D1: the expectedBudget argument does not exist, so it is ignored', () => {
    expect(applyAction(job({ budget: '5' }), 'fund', ['client'], 10, { expectedBudget: '1' }, reference).ok).toBe(true)
    expect(applyAction(job({ budget: '5' }), 'fund', ['client'], 10, { expectedBudget: '1' }, draft)).toMatchObject({ ok: false, code: 'budget_mismatch' })
  })
})
