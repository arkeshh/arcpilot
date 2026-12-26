/**
 * Documented differences between the ERC-8183 draft text (as read on eips.ethereum.org) and the verified source of the
 * AgenticCommerce implementation behind the Arc Testnet reference proxy (read from the Arc Testnet explorer).
 * ERC-8183 is a draft. Implementations differ, so none of this is a claim that either side is wrong.
 */
export interface KnownGap {
  topic: string
  draft: string
  reference: string
  effect: string
}

export const KNOWN_GAPS: KnownGap[] = [
  {
    topic: 'fund signature',
    draft: 'fund(jobId, expectedBudget, optParams). Reverts if job.budget != expectedBudget (front-running protection).',
    reference: 'fund(jobId, optParams). No expectedBudget argument, so there is no budget front-running guard.',
    effect: 'The Inspector offers two ABI profiles. A call with the wrong profile fails to dispatch.',
  },
  {
    topic: 'setProvider signature',
    draft: 'setProvider(jobId, provider, optParams?) with hooks.',
    reference: 'setProvider(jobId, provider). No optParams and no hook callbacks.',
    effect: 'Selected by the ABI profile.',
  },
  {
    topic: 'Who may call setBudget',
    draft: 'Client or provider.',
    reference: 'Provider only.',
    effect: 'Client-only setBudget is predicted as accepted by the model but reverts on the reference contract.',
  },
  {
    topic: 'Zero budget',
    draft: 'fund SHALL revert if the budget is zero.',
    reference: 'fund accepts a zero budget. submit is also allowed from Open when the budget is zero.',
    effect: 'The model flags fund on a zero budget as a revert; the reference contract does not.',
  },
  {
    topic: 'Behaviour after expiredAt',
    draft: 'Silent on whether submit, complete and reject still work after expiry. Anyone may claimRefund.',
    reference: 'submit, complete and reject have no expiry check. fund reverts at or after expiry. claimRefund works from expiry on.',
    effect: 'ArcPilot defaults to a strict model. Turn strict expiry off to model the reference behaviour.',
  },
  {
    topic: 'Unknown job IDs',
    draft: 'Not specified.',
    reference: 'getJob returns an all-zero struct for an unknown ID instead of reverting. Write functions revert with InvalidJob.',
    effect: 'The Inspector treats a zero client address as "job not found".',
  },
  {
    topic: 'Fees and extra events',
    draft: 'Optional platform fee in basis points.',
    reference: 'Platform and evaluator fees, plus an EvaluatorFeePaid event and hook whitelisting.',
    effect: 'The event decoder knows EvaluatorFeePaid. Fee maths is not modelled.',
  },
  {
    topic: 'JobCreated event shape',
    draft: 'Listed without the hook argument.',
    reference: 'Includes a hook argument, which changes the event topic.',
    effect: 'Both shapes are decoded.',
  },
]
