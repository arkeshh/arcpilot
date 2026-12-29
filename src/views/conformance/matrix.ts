export type MatrixStatus = 'pass' | 'fail' | 'different' | 'unsupported' | 'not-tested'

export interface MatrixRow {
  id: string
  area: 'Authorization' | 'Settlement' | 'Expiry' | 'Interface' | 'Events' | 'Fees and hooks' | 'Job creation'
  /** What the ERC-8183 draft text requires or leaves open. */
  draft: string
  /** What was observed on the Arc Testnet reference implementation. */
  observed: string
  status: MatrixStatus
  /** How the observation was made. Source reading alone is never reported as a pass. */
  evidence: 'Live testnet' | 'Local fork' | 'Source reading' | 'Computed now'
  explanation: string
}

/**
 * Rows come from docs/qa/CONFORMANCE-REPORT.md (local fork, 2026-12-25) and docs/qa/TESTNET-LIVE-REPORT.md (Arc Testnet, 2026-12-27).
 * "different" means the reference deviates from explicit draft text, or the draft is silent and ArcPilot's draft model assumes otherwise.
 * "unsupported" means a draft feature is absent from the reference. The proxy is upgradeable, so re-run the QA scripts before relying on a row.
 */
export const MATRIX: MatrixRow[] = [
  { id: 'A1', area: 'Authorization', draft: 'Only the evaluator completes or rejects a submitted job.', observed: 'complete by the provider, the client and an unrelated address each reverted with Unauthorized().', status: 'pass', evidence: 'Live testnet', explanation: 'Checked with eth_call on a submitted job, then confirmed by a successful complete from the evaluator.' },
  { id: 'A2', area: 'Authorization', draft: 'setBudget may be called by the client or the provider.', observed: 'The client reverted with Unauthorized(). The provider succeeded.', status: 'different', evidence: 'Live testnet', explanation: 'The reference allows only the provider. The draft model predicts the client may call it; the reference profile predicts the contract correctly.' },
  { id: 'A3', area: 'Authorization', draft: 'The client may reject an Open job; the evaluator may reject a Funded or Submitted job.', observed: 'Matches on the fork: client reject while Open, evaluator reject while Funded.', status: 'pass', evidence: 'Local fork', explanation: 'Funded reject was not run on Arc Testnet.' },
  { id: 'S1', area: 'Settlement', draft: 'A funded and completed job pays the provider the budget.', observed: 'Job 197108: the provider received exactly 0.01 USDC and the escrow returned to its starting balance.', status: 'pass', evidence: 'Live testnet', explanation: 'Both fees are 0 on this deployment, so a fee split was not observed.' },
  { id: 'S2', area: 'Settlement', draft: 'A settled job cannot be settled again.', observed: 'After Completed, complete, fund, reject and claimRefund each reverted with WrongStatus(). After Expired, a second claimRefund reverted.', status: 'pass', evidence: 'Live testnet', explanation: 'No second settlement was possible in any attempt.' },
  { id: 'S3', area: 'Settlement', draft: 'submit is possible only on a Funded job.', observed: 'submit before funding reverted with WrongStatus() when the budget was not zero. With a zero budget, submit from Open succeeds.', status: 'different', evidence: 'Local fork', explanation: 'The zero-budget path is the difference (see Z1).' },
  { id: 'Z1', area: 'Settlement', draft: 'fund SHALL revert when the budget is zero.', observed: 'fund with a zero budget succeeded and the job became Funded.', status: 'different', evidence: 'Local fork', explanation: 'A zero-budget job can be funded and finished without moving any token.' },
  { id: 'X1', area: 'Expiry', draft: 'After expiry anyone may trigger the refund; the text is silent on submit, complete and reject after expiry.', observed: 'complete and submit after expiry succeeded. fund after expiry reverted. claimRefund before expiry reverted with WrongStatus().', status: 'different', evidence: 'Local fork', explanation: 'ArcPilot defaults to a strict draft model that blocks evaluation after expiry. Use the reference profile or turn strict expiry off to model the contract.' },
  { id: 'X2', area: 'Expiry', draft: 'Anyone may claim the refund once the job has expired.', observed: 'A third-party wallet called claimRefund after expiry; the state became Expired and the client got the budget back.', status: 'pass', evidence: 'Live testnet', explanation: 'Job 197109. A second call reverted with WrongStatus().' },
  { id: 'I1', area: 'Interface', draft: 'fund(jobId, expectedBudget, optParams) reverts if the budget changed.', observed: 'The deployment has fund(jobId, optParams). The three-argument selector is absent.', status: 'unsupported', evidence: 'Local fork', explanation: 'The reference has no budget front-running guard. Select the matching ABI profile in the inspector.' },
  { id: 'I2', area: 'Interface', draft: 'setProvider(jobId, provider, optParams?) with hook forwarding.', observed: 'The deployment has setProvider(jobId, provider). The three-argument form is absent.', status: 'unsupported', evidence: 'Local fork', explanation: 'Selected by the ABI profile.' },
  { id: 'I3', area: 'Interface', draft: 'Behaviour for an unknown job ID is not specified.', observed: 'getJob returns an all-zero struct. Write functions revert with InvalidJob().', status: 'pass', evidence: 'Local fork', explanation: 'Safe for writes. The inspector treats a zero client as "job does not exist".' },
  { id: 'E1', area: 'Events', draft: 'JobCreated(jobId, client, provider, evaluator, expiredAt).', observed: 'The emitted topic matches the six-argument signature that includes hook.', status: 'different', evidence: 'Local fork', explanation: 'An indexer using the draft signature would miss these events. ArcPilot filters on the indexed job ID and decodes both shapes.' },
  { id: 'C1', area: 'Job creation', draft: 'createJob reverts if expiredAt is not in the future.', observed: 'The reference requires expiredAt more than 5 minutes ahead; 60 seconds reverted with ExpiryTooShort(). Live jobs with +7 minutes and +3 days succeeded.', status: 'different', evidence: 'Local fork', explanation: 'Stricter than the draft. Not modelled by ArcPilot.' },
  { id: 'C2', area: 'Job creation', draft: 'A hook is optional; its address comes from the client.', observed: 'A non-zero hook that the admin has not whitelisted reverted with HookNotWhitelisted().', status: 'different', evidence: 'Local fork', explanation: 'Not modelled by ArcPilot.' },
  { id: 'F1', area: 'Fees and hooks', draft: 'An optional platform fee in basis points.', observed: 'Both fees are 0 on the live deployment, so no live fee was ever charged. On a local fork with the fees set to 2% and 1%, treasury, evaluator and provider payouts were exact and always summed to the budget (budgets 1, 99, 100, 101 and 12,345), and reject and expiry refunds took no fee.', status: 'pass', evidence: 'Local fork', explanation: 'Verified with a standard 6-decimal ERC-20 standing in for USDC, because anvil cannot run Arc\'s native-USDC token. It is not verified with the real USDC token and not live: the fee arithmetic is, the token integration is not.' },
  { id: 'F2', area: 'Fees and hooks', draft: 'Hook callbacks receive data encoded as abi.encode(amount, optParams).', observed: 'In the source, hook data starts with an extra msg.sender argument. No hook was executed.', status: 'not-tested', evidence: 'Source reading', explanation: 'Hook behaviour is out of scope for ArcPilot. A hook written to the draft encoding would decode these payloads wrongly.' },
]

export const STATUS_LABEL: Record<MatrixStatus, string> = { pass: 'Pass', fail: 'Fail', different: 'Different', unsupported: 'Unsupported', 'not-tested': 'Not tested' }
export const STATUS_BADGE: Record<MatrixStatus, string> = { pass: 'badge-pass', fail: 'badge-fail', different: 'badge-warn', unsupported: 'badge-info', 'not-tested': '' }
