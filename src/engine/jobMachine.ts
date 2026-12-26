import {
  ZERO_ADDRESS,
  type Action,
  type JobRoles,
  type JobSnapshot,
  type MachineOptions,
  type Role,
  type TransitionResult,
  type ErrorCode,
} from './types'

/**
 * Local reference model of the ERC-8183 (draft) job state machine.
 * It is a model of the specification text, not of any deployed contract: deployed
 * implementations may differ, and passing here proves nothing about their security.
 */
export const DEFAULT_MACHINE_OPTIONS: MachineOptions = { strictExpiry: true, profile: 'draft' }

export function roleOf(job: JobRoles, caller: string): Role {
  const c = caller.toLowerCase()
  if (c === job.client.toLowerCase()) return 'client'
  if (c === job.provider.toLowerCase() && job.provider !== ZERO_ADDRESS) return 'provider'
  if (c === job.evaluator.toLowerCase()) return 'evaluator'
  return 'stranger'
}

/** Roles may overlap on a real job (evaluator === client is allowed by the spec). Returns every role the caller holds. */
export function rolesOf(job: JobRoles, caller: string): Role[] {
  const c = caller.toLowerCase()
  const out: Role[] = []
  if (c === job.client.toLowerCase()) out.push('client')
  if (job.provider !== ZERO_ADDRESS && c === job.provider.toLowerCase()) out.push('provider')
  if (c === job.evaluator.toLowerCase()) out.push('evaluator')
  return out.length ? out : ['stranger']
}

export interface ActionArgs {
  provider?: string
  amount?: string
  expectedBudget?: string
  deliverable?: string
  reason?: string
}

const fail = (code: ErrorCode, message: string): TransitionResult => ({ ok: false, code, message })

/** Apply one action by `callerRoles` at time `now` (unix seconds). Pure: returns a new snapshot. */
export function applyAction(
  job: JobSnapshot,
  action: Action,
  callerRoles: Role | Role[],
  now: number,
  args: ActionArgs = {},
  options: MachineOptions = DEFAULT_MACHINE_OPTIONS,
): TransitionResult {
  const roles = Array.isArray(callerRoles) ? callerRoles : [callerRoles]
  const has = (r: Role) => roles.includes(r)
  const expired = now >= job.expiredAt
  const next: JobSnapshot = { ...job }
  const ref = options.profile === 'arc-reference'
  const strictExpiry = ref ? false : options.strictExpiry

  if (action !== 'claimRefund' && strictExpiry && expired && ['Funded', 'Submitted'].includes(job.state) && action !== 'setBudget') {
    return fail('expired', `Job expired at ${job.expiredAt}; only claimRefund is accepted.`)
  }

  switch (action) {
    case 'setProvider': {
      if (!has('client')) return fail('unauthorized', 'Only the client may set the provider.')
      if (job.state !== 'Open') return fail('invalid_state', `setProvider requires Open, job is ${job.state}.`)
      if (job.provider !== ZERO_ADDRESS) return fail('provider_already_set', 'Provider is already set.')
      if (!args.provider || args.provider === ZERO_ADDRESS) return fail('zero_address', 'Provider must not be the zero address.')
      next.provider = args.provider as JobSnapshot['provider']
      return { ok: true, job: next, events: ['ProviderSet'] }
    }
    case 'setBudget': {
      if (ref ? !has('provider') : !has('client') && !has('provider')) return fail('unauthorized', ref ? 'Only the provider may set the budget (reference implementation).' : 'Only the client or provider may set the budget.')
      if (job.state !== 'Open') return fail('invalid_state', `setBudget requires Open, job is ${job.state}.`)
      next.budget = args.amount ?? job.budget
      return { ok: true, job: next, events: ['BudgetSet'] }
    }
    case 'fund': {
      if (!has('client')) return fail('unauthorized', 'Only the client may fund the job.')
      if (job.state !== 'Open') return fail('invalid_state', `fund requires Open, job is ${job.state}.`)
      if (!ref && BigInt(job.budget) === 0n) return fail('zero_budget', 'Budget is zero.')
      if (job.provider === ZERO_ADDRESS) return fail('provider_not_set', 'Provider must be set before funding.')
      if (ref && expired) return fail('expired', 'fund is rejected at or after expiry (reference implementation).')
      if (!ref && args.expectedBudget !== undefined && args.expectedBudget !== job.budget) return fail('budget_mismatch', 'expectedBudget differs from job budget (front-run protection).')
      next.state = 'Funded'
      return { ok: true, job: next, events: ['JobFunded'] }
    }
    case 'submit': {
      if (!has('provider')) return fail('unauthorized', 'Only the provider may submit.')
      const openZeroBudget = ref && job.state === 'Open' && BigInt(job.budget) === 0n
      if (job.state !== 'Funded' && !openZeroBudget) return fail('invalid_state', `submit requires Funded${ref ? ' (or Open with a zero budget)' : ''}, job is ${job.state}.`)
      next.state = 'Submitted'
      next.deliverable = args.deliverable
      return { ok: true, job: next, events: ['JobSubmitted'] }
    }
    case 'complete': {
      if (!has('evaluator')) return fail('unauthorized', 'Only the evaluator may complete.')
      if (job.state !== 'Submitted') return fail('invalid_state', `complete requires Submitted, job is ${job.state}.`)
      next.state = 'Completed'
      next.reason = args.reason
      return { ok: true, job: next, events: ['JobCompleted', 'PaymentReleased'] }
    }
    case 'reject': {
      if (job.state === 'Open') {
        if (!has('client')) return fail('unauthorized', 'Only the client may reject an Open job.')
        next.state = 'Rejected'
        next.reason = args.reason
        return { ok: true, job: next, events: ['JobRejected'] }
      }
      if (job.state === 'Funded' || job.state === 'Submitted') {
        if (!has('evaluator')) return fail('unauthorized', `Only the evaluator may reject a ${job.state} job.`)
        next.state = 'Rejected'
        next.reason = args.reason
        return { ok: true, job: next, events: ['JobRejected', 'Refunded'] }
      }
      return fail('invalid_state', `reject is not valid in state ${job.state}.`)
    }
    case 'claimRefund': {
      if (job.state !== 'Funded' && job.state !== 'Submitted') return fail('invalid_state', `claimRefund requires Funded or Submitted, job is ${job.state}.`)
      if (!expired) return fail('not_expired', 'Job has not expired yet.')
      next.state = 'Expired'
      return { ok: true, job: next, events: ['JobExpired', 'Refunded'] }
    }
  }
}

/** Which actions would the model accept right now for these roles? Used by the lifecycle UI. */
export function allowedActions(job: JobSnapshot, roles: Role[], now: number, options?: MachineOptions): Action[] {
  const all: Action[] = ['setProvider', 'setBudget', 'fund', 'submit', 'complete', 'reject', 'claimRefund']
  return all.filter((a) => {
    const args: ActionArgs = { provider: '0x0000000000000000000000000000000000000001', expectedBudget: job.budget, amount: job.budget }
    return applyAction(job, a, roles, now, args, options).ok
  })
}
