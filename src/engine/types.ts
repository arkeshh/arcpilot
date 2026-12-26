/**
 * ArcPilot core types. The engine (src/engine) has no dependency on React,
 * the browser, or any blockchain client, so the same code powers the UI,
 * the CLI and the test suite.
 */

export const ARCPILOT_VERSION = '0.1.0'
export const EVIDENCE_SCHEMA_VERSION = 'arcpilot.evidence/1'

export type Address = `0x${string}`
export const ZERO_ADDRESS: Address = '0x0000000000000000000000000000000000000000'

export type JobState = 'Open' | 'Funded' | 'Submitted' | 'Completed' | 'Rejected' | 'Expired'
export const JOB_STATES: readonly JobState[] = ['Open', 'Funded', 'Submitted', 'Completed', 'Rejected', 'Expired']
export const TERMINAL_STATES: readonly JobState[] = ['Completed', 'Rejected', 'Expired']

export type RuleType =
  | 'json_schema'
  | 'required_fields'
  | 'min_array_items'
  | 'file_manifest'
  | 'sha256_match'
  | 'file_format'
  | 'expected_value'
  | 'deadline'
  | 'job_expiry'
  | 'submission_metadata'

export const RULE_TYPES: readonly RuleType[] = [
  'json_schema',
  'required_fields',
  'min_array_items',
  'file_manifest',
  'sha256_match',
  'file_format',
  'expected_value',
  'deadline',
  'job_expiry',
  'submission_metadata',
]

export interface Rule {
  id: string
  type: RuleType
  /** Version of this rule definition. Bumped by the Studio whenever the rule changes. */
  version: number
  label: string
  config: Record<string, unknown>
}

export interface EvaluatorConfig {
  id: string
  name: string
  description: string
  /** Monotonic version of the whole configuration. */
  version: number
  createdAt: string
  updatedAt: string
  templateId?: string
  rules: Rule[]
}

/** Everything a deterministic evaluator is allowed to look at. No clock, no network. */
export interface EvalContext {
  rawDeliverable: string
  /** SHA-256 the provider claims for the deliverable (hex, optional 0x prefix). */
  declaredHash?: string
  /** Unix seconds. */
  submittedAt: number
  /** Unix seconds. */
  evaluatedAt: number
  /** Unix seconds: the job's expiredAt. */
  jobExpiredAt: number
  metadata?: Record<string, unknown>
  /** Optional file contents keyed by manifest path, enabling manifest hash checks. */
  files?: Record<string, string>
}

export type RuleOutcome = 'pass' | 'fail' | 'error'

export interface RuleResult {
  ruleId: string
  type: RuleType
  version: number
  label: string
  config: Record<string, unknown>
  expected: unknown
  actual: unknown
  result: RuleOutcome
  explanation: string
}

export type Verdict = 'complete' | 'reject' | 'invalid_config'

export interface EvaluationResult {
  verdict: Verdict
  verdictReason: string
  checks: RuleResult[]
  deliverableHash: string
  configHash: string
  configVersion: number
  evaluatorId: string
  passed: number
  failed: number
  errored: number
}

/** Synthetic or real addresses for the roles of one job. */
export interface JobRoles {
  client: Address
  provider: Address
  evaluator: Address
}

export interface JobSnapshot extends JobRoles {
  id: string
  state: JobState
  /** Budget in USDC atomic units (6 decimals), as a decimal string. */
  budget: string
  createdAt: number
  expiredAt: number
  hook: Address
  /** Deliverable commitment (bytes32 hex) once submitted. */
  deliverable?: string
  /** Attestation reason (bytes32 hex) once completed or rejected. */
  reason?: string
}

export type Action = 'setProvider' | 'setBudget' | 'fund' | 'submit' | 'complete' | 'reject' | 'claimRefund'
export const ACTIONS: readonly Action[] = ['setProvider', 'setBudget', 'fund', 'submit', 'complete', 'reject', 'claimRefund']

export type Role = 'client' | 'provider' | 'evaluator' | 'stranger'
export const ROLES: readonly Role[] = ['client', 'provider', 'evaluator', 'stranger']

export type ErrorCode =
  | 'invalid_state'
  | 'unauthorized'
  | 'not_expired'
  | 'expired'
  | 'zero_budget'
  | 'provider_not_set'
  | 'provider_already_set'
  | 'zero_address'
  | 'budget_mismatch'
  | 'unknown_job'
  | 'invalid_config'

export type TransitionResult =
  | { ok: true; job: JobSnapshot; events: string[] }
  | { ok: false; code: ErrorCode; message: string }

export interface MachineOptions {
  /**
   * The draft spec does not say whether submit/complete/reject are still allowed after expiredAt.
   * When true (default), the local model blocks them and only claimRefund is accepted.
   */
  strictExpiry: boolean
  /**
   * 'draft' (default) models the ERC-8183 draft text. 'arc-reference' models the behaviour observed in the verified
   * AgenticCommerce implementation behind the Arc Testnet reference proxy (see docs/qa/CONFORMANCE-REPORT.md):
   * setBudget is provider-only, fund accepts a zero budget and has no expectedBudget guard, submit is allowed from Open
   * when the budget is zero, submit/complete/reject have no expiry check, and fund reverts at or after expiry.
   * `strictExpiry` is ignored under 'arc-reference'.
   */
  profile?: 'draft' | 'arc-reference'
}

export type EvidenceCheck = RuleResult

export interface EvidenceBundle {
  schemaVersion: string
  arcpilotVersion: string
  runId: string
  source: 'simulation' | 'cli' | 'manual'
  jobId: string
  chainId: number | null
  contractAddress: string | null
  deliverableHash: string
  evaluatorId: string
  evaluatorConfigVersion: number
  configHash: string
  checks: EvidenceCheck[]
  result: Verdict
  verdictReason: string
  /** bytes32 value an evaluator could pass as the `reason` of complete/reject. */
  suggestedReason: string
  timestamp: string
  integrity: { algorithm: 'sha256'; canonicalization: 'arcpilot-c14n/1'; hash: string }
  /**
   * Optional EIP-191 signature over a message that contains the integrity hash. It is not covered by the integrity hash
   * itself (it signs it), so adding or removing a signature never changes `integrity.hash`.
   */
  signature?: { scheme: 'eip191'; signer: string; signature: string }
}

/** One simulation scenario: a job, a submission, an actor and a point in time. */
export interface SimInput {
  job: JobSnapshot
  rawDeliverable: string
  /** The string 'auto' computes the correct SHA-256, 'none' declares nothing, anything else is the literal declared hash. */
  declaredHash: string
  submittedAt: number
  evaluatedAt: number
  /** Role of the account that attempts the evaluation. */
  caller: Role
  /** Number of evaluations already applied before this attempt (duplicate evaluation). */
  priorEvaluations: number
  /** When true the flow is an expiry refund (claimRefund) instead of an evaluation. */
  flow: 'evaluate' | 'expire'
  metadata?: Record<string, unknown>
  files?: Record<string, string>
}

export type SimOutcome = 'complete' | 'reject' | 'revert' | 'refund'

export interface SimExpected {
  outcome: SimOutcome
  finalState: JobState
  /** Rule IDs expected to fail (only meaningful for 'reject'). */
  failedRules?: string[]
  /** Error code expected when outcome is 'revert'. */
  errorCode?: ErrorCode
}

export interface TestCase {
  id: string
  name: string
  description: string
  builtin?: boolean
  tags?: string[]
  input: SimInput
  expected: SimExpected
}

export interface SimActual {
  outcome: SimOutcome
  finalState: JobState
  failedRules: string[]
  errorCode?: ErrorCode
  errorMessage?: string
}

export interface TestResult {
  testId: string
  testName: string
  status: 'PASS' | 'FAIL'
  expected: SimExpected
  actual: SimActual
  failureReason?: string
  evaluation?: EvaluationResult
  executedAt: string
  durationMs: number
}

export interface SuiteRun {
  id: string
  suite: string
  startedAt: string
  durationMs: number
  configId: string
  configName: string
  configVersion: number
  configHash: string
  results: TestResult[]
}
