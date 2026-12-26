import { applyAction, DEFAULT_MACHINE_OPTIONS } from './jobMachine'
import { validateEvaluatorConfig } from './schemas'
import {
  ACTIONS,
  JOB_STATES,
  ROLES,
  ZERO_ADDRESS,
  type Action,
  type Address,
  type ErrorCode,
  type JobSnapshot,
  type JobState,
  type MachineOptions,
  type Role,
} from './types'

/**
 * Conformance cases written from the ERC-8183 draft text, independent of the model in jobMachine.ts.
 * They exercise the LOCAL reference model. Use the Job Inspector's on-chain probe to compare a deployed contract.
 */
export interface ConformanceCase {
  id: string
  group: 'matrix' | 'preconditions' | 'roles' | 'expiry' | 'config'
  name: string
  specRef: string
  state: JobState
  action: Action
  roles: Role[]
  /** Time relative to expiry: 'before' or 'after'. */
  time: 'before' | 'after'
  budget: string
  providerSet: boolean
  /** Arguments given to the call. */
  args?: { provider?: string; expectedBudget?: string }
  expect: { ok: boolean; next?: JobState; code?: ErrorCode }
  /** Expectation under the 'arc-reference' profile when it differs from the draft expectation. */
  referenceExpect?: { ok: boolean; next?: JobState; code?: ErrorCode }
  custom?: boolean
}

export interface ConformanceResult {
  caseId: string
  status: 'PASS' | 'FAIL'
  attempted: string
  expectedText: string
  actualText: string
  explanation: string
}

const P: Address = '0x2222222222222222222222222222222222222222'
const NOW = 1_800_000_000
const EXPIRY = NOW + 1000

/** Compact spec table: which (state, role) may perform each action, and the state that results. */
function specExpectation(state: JobState, action: Action, role: Role, expired: boolean): { ok: boolean; next?: JobState } {
  switch (action) {
    case 'setProvider':
      return state === 'Open' && role === 'client' ? { ok: true, next: 'Open' } : { ok: false }
    case 'setBudget':
      return state === 'Open' && (role === 'client' || role === 'provider') ? { ok: true, next: 'Open' } : { ok: false }
    case 'fund':
      return state === 'Open' && role === 'client' ? { ok: true, next: 'Funded' } : { ok: false }
    case 'submit':
      return state === 'Funded' && role === 'provider' && !expired ? { ok: true, next: 'Submitted' } : { ok: false }
    case 'complete':
      return state === 'Submitted' && role === 'evaluator' && !expired ? { ok: true, next: 'Completed' } : { ok: false }
    case 'reject':
      if (state === 'Open' && role === 'client') return { ok: true, next: 'Rejected' }
      if ((state === 'Funded' || state === 'Submitted') && role === 'evaluator' && !expired) return { ok: true, next: 'Rejected' }
      return { ok: false }
    case 'claimRefund':
      return (state === 'Funded' || state === 'Submitted') && expired ? { ok: true, next: 'Expired' } : { ok: false }
  }
}

/**
 * Compact table for the 'arc-reference' profile, written from the verified AgenticCommerce source and the behaviours
 * observed on a local fork (docs/qa/CONFORMANCE-REPORT.md). It is deliberately a separate table from the draft one.
 * Matrix cases use a non-zero budget with the provider set.
 */
function referenceExpectation(state: JobState, action: Action, role: Role, expired: boolean): { ok: boolean; next?: JobState } {
  switch (action) {
    case 'setProvider':
      return state === 'Open' && role === 'client' ? { ok: true, next: 'Open' } : { ok: false }
    case 'setBudget':
      return state === 'Open' && role === 'provider' ? { ok: true, next: 'Open' } : { ok: false }
    case 'fund':
      return state === 'Open' && role === 'client' && !expired ? { ok: true, next: 'Funded' } : { ok: false }
    case 'submit':
      return state === 'Funded' && role === 'provider' ? { ok: true, next: 'Submitted' } : { ok: false }
    case 'complete':
      return state === 'Submitted' && role === 'evaluator' ? { ok: true, next: 'Completed' } : { ok: false }
    case 'reject':
      if (state === 'Open' && role === 'client') return { ok: true, next: 'Rejected' }
      if ((state === 'Funded' || state === 'Submitted') && role === 'evaluator') return { ok: true, next: 'Rejected' }
      return { ok: false }
    case 'claimRefund':
      return (state === 'Funded' || state === 'Submitted') && expired ? { ok: true, next: 'Expired' } : { ok: false }
  }
}

function matrixCases(): ConformanceCase[] {
  const out: ConformanceCase[] = []
  for (const state of JOB_STATES) {
    for (const action of ACTIONS) {
      for (const role of ROLES) {
        const times: Array<'before' | 'after'> = action === 'claimRefund' ? ['before', 'after'] : ['before']
        for (const time of times) {
          const e = specExpectation(state, action, role, time === 'after')
          out.push({
            id: `m-${state}-${action}-${role}-${time}`,
            group: 'matrix',
            name: `${state} / ${action} / ${role}${action === 'claimRefund' ? ` / ${time} expiry` : ''}`,
            specRef: 'State Machine + Core Functions',
            state,
            action,
            roles: [role],
            time,
            budget: '5000000',
            // setProvider needs a job created without a provider; every other action is exercised with one set.
            providerSet: action !== 'setProvider',
            args: action === 'setProvider' ? { provider: P } : undefined,
            expect: e,
            referenceExpect: referenceExpectation(state, action, role, time === 'after'),
          })
        }
      }
    }
  }
  return out
}

function special(): ConformanceCase[] {
  const c = (id: string, group: ConformanceCase['group'], name: string, specRef: string, p: Partial<ConformanceCase> & Pick<ConformanceCase, 'state' | 'action' | 'roles' | 'expect'>): ConformanceCase => ({
    id, group, name, specRef, time: 'before', budget: '5000000', providerSet: true, ...p,
  })
  return [
    c('p-fund-zero-budget', 'preconditions', 'fund reverts when budget is zero', 'fund: SHALL revert if budget is zero', { state: 'Open', action: 'fund', roles: ['client'], budget: '0', expect: { ok: false, code: 'zero_budget' }, referenceExpect: { ok: true, next: 'Funded' } }),
    c('p-fund-no-provider', 'preconditions', 'fund reverts when provider is not set', 'fund: SHALL revert if provider is not set', { state: 'Open', action: 'fund', roles: ['client'], providerSet: false, expect: { ok: false, code: 'provider_not_set' } }),
    c('p-fund-budget-mismatch', 'preconditions', 'fund reverts when expectedBudget differs', 'fund: front-running protection', { state: 'Open', action: 'fund', roles: ['client'], args: { expectedBudget: '1' }, expect: { ok: false, code: 'budget_mismatch' }, referenceExpect: { ok: true, next: 'Funded' } }),
    c('p-fund-ok', 'preconditions', 'fund succeeds with matching expectedBudget', 'fund', { state: 'Open', action: 'fund', roles: ['client'], args: { expectedBudget: '5000000' }, expect: { ok: true, next: 'Funded' } }),
    c('p-setprovider-zero', 'preconditions', 'setProvider reverts for the zero address', 'setProvider: SHALL revert if provider == address(0)', { state: 'Open', action: 'setProvider', roles: ['client'], providerSet: false, args: { provider: ZERO_ADDRESS }, expect: { ok: false, code: 'zero_address' } }),
    c('p-setprovider-twice', 'preconditions', 'setProvider reverts when a provider is already set', 'setProvider: SHALL revert if current provider != 0', { state: 'Open', action: 'setProvider', roles: ['client'], providerSet: true, args: { provider: P }, expect: { ok: false, code: 'provider_already_set' } }),
    c('r-evaluator-is-client-completes', 'roles', 'evaluator == client may complete', 'Roles: evaluator MAY be the client', { state: 'Submitted', action: 'complete', roles: ['client', 'evaluator'], expect: { ok: true, next: 'Completed' } }),
    c('r-client-cannot-complete', 'roles', 'client alone cannot complete', 'complete: Called by evaluator only', { state: 'Submitted', action: 'complete', roles: ['client'], expect: { ok: false, code: 'unauthorized' } }),
    c('r-client-cannot-reject-submitted', 'roles', 'client cannot reject once Submitted', 'reject: client only when Open', { state: 'Submitted', action: 'reject', roles: ['client'], expect: { ok: false, code: 'unauthorized' } }),
    c('r-evaluator-cannot-reject-open', 'roles', 'evaluator cannot reject an Open job', 'reject: client when Open', { state: 'Open', action: 'reject', roles: ['evaluator'], expect: { ok: false, code: 'unauthorized' } }),
    c('r-terminal-reject', 'roles', 'terminal job cannot be rejected', 'Completed/Rejected/Expired are terminal', { state: 'Completed', action: 'reject', roles: ['evaluator'], expect: { ok: false, code: 'invalid_state' } }),
    c('e-refund-before-expiry', 'expiry', 'claimRefund reverts before expiry', 'claimRefund: only when expired', { state: 'Submitted', action: 'claimRefund', roles: ['stranger'], expect: { ok: false, code: 'not_expired' } }),
    c('e-refund-anyone-after-expiry', 'expiry', 'anyone may claimRefund after expiry', 'claimRefund: RECOMMENDS allowing anyone', { state: 'Funded', action: 'claimRefund', roles: ['stranger'], time: 'after', expect: { ok: true, next: 'Expired' } }),
    c('e-refund-open', 'expiry', 'claimRefund is not valid for an Open job', 'claimRefund: Funded or Submitted only', { state: 'Open', action: 'claimRefund', roles: ['client'], time: 'after', expect: { ok: false, code: 'invalid_state' } }),
    c('e-complete-after-expiry', 'expiry', 'complete after expiry is blocked (model assumption)', 'Draft text is silent; ArcPilot models strict expiry', { state: 'Submitted', action: 'complete', roles: ['evaluator'], time: 'after', expect: { ok: false, code: 'expired' }, referenceExpect: { ok: true, next: 'Completed' } }),
    c('e-fund-after-expiry', 'expiry', 'fund after expiry (draft text is silent)', 'Draft text is silent; the reference implementation reverts', { state: 'Open', action: 'fund', roles: ['client'], time: 'after', expect: { ok: true, next: 'Funded' }, referenceExpect: { ok: false, code: 'expired' } }),
    c('p-submit-open-zero-budget', 'preconditions', 'submit from Open with a zero budget', 'submit: SHALL revert if job is not Funded', { state: 'Open', action: 'submit', roles: ['provider'], budget: '0', expect: { ok: false, code: 'invalid_state' }, referenceExpect: { ok: true, next: 'Submitted' } }),
    c('p-setbudget-client-only', 'roles', 'client alone calls setBudget', 'setBudget: Called by client or provider', { state: 'Open', action: 'setBudget', roles: ['client'], expect: { ok: true, next: 'Open' }, referenceExpect: { ok: false, code: 'unauthorized' } }),
  ]
}

export const CONFORMANCE_CASES: ConformanceCase[] = [...matrixCases(), ...special()]

export function buildJob(c: Pick<ConformanceCase, 'state' | 'budget' | 'providerSet' | 'time'>): { job: JobSnapshot; now: number } {
  return {
    job: {
      id: 'conf', client: '0x1111111111111111111111111111111111111111', provider: c.providerSet ? P : ZERO_ADDRESS,
      evaluator: '0x3333333333333333333333333333333333333333', state: c.state, budget: c.budget, createdAt: NOW - 100, expiredAt: EXPIRY, hook: ZERO_ADDRESS,
    },
    now: c.time === 'after' ? EXPIRY + 1 : NOW,
  }
}

export function runConformanceCase(c: ConformanceCase, options: MachineOptions = DEFAULT_MACHINE_OPTIONS): ConformanceResult {
  const { job, now } = buildJob(c)
  const useRef = options.profile === 'arc-reference'
  const expect = useRef && c.referenceExpect ? c.referenceExpect : c.expect
  const r = applyAction(job, c.action, c.roles, now, { provider: c.args?.provider, expectedBudget: c.args?.expectedBudget, amount: c.budget }, options)
  const attempted = `${c.roles.join('+')} calls ${c.action} on a ${c.state} job${c.time === 'after' ? ' after expiry' : ''}`
  const expectedText = expect.ok ? `succeeds, state becomes ${expect.next ?? c.state}` : `reverts${expect.code ? ` (${expect.code})` : ''}`
  const actualText = r.ok ? `succeeded, state is ${r.job.state}` : `reverted (${r.code}): ${r.message}`
  let pass = r.ok === expect.ok
  if (pass && r.ok && expect.next) pass = r.job.state === expect.next
  if (pass && !r.ok && expect.code) pass = r.code === expect.code
  return { caseId: c.id, status: pass ? 'PASS' : 'FAIL', attempted, expectedText, actualText, explanation: useRef ? `${c.specRef} (reference-implementation profile)` : c.specRef }
}

export function runConformance(cases: ConformanceCase[] = CONFORMANCE_CASES, options?: MachineOptions): ConformanceResult[] {
  return cases.map((c) => runConformanceCase(c, options))
}

/** Config-level conformance: invalid evaluator configurations must be rejected before they can evaluate anything. */
export function runConfigConformance(): ConformanceResult[] {
  const now = new Date().toISOString()
  const mk = (rules: unknown): unknown => ({ id: 'x', name: 'x', description: '', version: 1, createdAt: now, updatedAt: now, rules })
  const rule = (o: Record<string, unknown>) => ({ id: 'a', type: 'required_fields', version: 1, label: 'l', config: { fields: ['x'] }, ...o })
  const cases: Array<[string, unknown]> = [
    ['no rules', mk([])],
    ['duplicate rule ids', mk([rule({}), rule({})])],
    ['unknown rule type', mk([rule({ type: 'run_script' })])],
    ['malformed rule config', mk([rule({ config: { fields: 'x' } })])],
    ['fixed sha256 without hash', mk([rule({ type: 'sha256_match', config: { source: 'fixed' } })])],
    ['remote schema ref', mk([rule({ type: 'json_schema', config: { schema: { $ref: 'https://example.com/schema.json' } } })])],
  ]
  return cases.map(([name, cfg]) => {
    const v = validateEvaluatorConfig(cfg)
    return { caseId: `cfg-${name}`, status: v.ok ? 'FAIL' : 'PASS', attempted: `validate evaluator config with ${name}`, expectedText: 'configuration rejected', actualText: v.ok ? 'accepted' : `rejected: ${v.issues[0]?.message ?? 'invalid'}`, explanation: 'Invalid evaluator configuration' }
  })
}
