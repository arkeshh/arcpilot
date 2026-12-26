import { recoverMessageAddress, type Hex } from 'viem'
import { z } from 'zod'
import { canonicalize, newId, sha256Hex, toBytes32 } from './hash'
import { ARCPILOT_VERSION, EVIDENCE_SCHEMA_VERSION, type EvaluationResult, type EvidenceBundle } from './types'

const checkSchema = z.object({
  ruleId: z.string(),
  type: z.string(),
  version: z.number(),
  label: z.string(),
  config: z.record(z.string(), z.unknown()),
  expected: z.unknown(),
  actual: z.unknown(),
  result: z.enum(['pass', 'fail', 'error']),
  explanation: z.string(),
})

export const evidenceSchema = z.object({
  schemaVersion: z.string(),
  arcpilotVersion: z.string(),
  runId: z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/, 'runId may only contain letters, digits, dot, dash and underscore'),
  source: z.enum(['simulation', 'cli', 'manual']),
  jobId: z.string(),
  chainId: z.number().int().nullable(),
  contractAddress: z.string().nullable(),
  deliverableHash: z.string().regex(/^[0-9a-f]{64}$/),
  evaluatorId: z.string(),
  evaluatorConfigVersion: z.number().int(),
  configHash: z.string().regex(/^[0-9a-f]{64}$/),
  checks: z.array(checkSchema),
  result: z.enum(['complete', 'reject', 'invalid_config']),
  verdictReason: z.string(),
  suggestedReason: z.string().regex(/^0x[0-9a-f]{64}$/),
  timestamp: z.string(),
  integrity: z.object({ algorithm: z.literal('sha256'), canonicalization: z.literal('arcpilot-c14n/1'), hash: z.string().regex(/^[0-9a-f]{64}$/) }),
  signature: z
    .object({ scheme: z.literal('eip191'), signer: z.string().regex(/^0x[0-9a-fA-F]{40}$/), signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/) })
    .optional(),
})

/** The hash covers every field except `integrity` and `signature` (the signature signs the hash, so it cannot be inside it). */
export async function computeIntegrityHash(bundle: Omit<EvidenceBundle, 'integrity'> | EvidenceBundle): Promise<string> {
  const { integrity: _ignored, signature: _sig, ...rest } = bundle as EvidenceBundle
  return sha256Hex(canonicalize(rest))
}

/** The exact text a wallet signs. It names the integrity hash and the run, so a signature cannot be moved to another bundle. */
export function evidenceSigningMessage(bundle: Pick<EvidenceBundle, 'runId' | 'integrity'>): string {
  return `ArcPilot evidence/1\nintegrity:${bundle.integrity.hash}\nrun:${bundle.runId}`
}

export function attachSignature(bundle: EvidenceBundle, signer: string, signature: string): EvidenceBundle {
  return { ...bundle, signature: { scheme: 'eip191', signer, signature } }
}

export interface SignatureReport {
  present: boolean
  valid: boolean
  signer?: string
  recovered?: string
  message?: string
  reason: string
}

/**
 * Checks that the signature was produced by the key behind `signer` over this bundle's integrity hash.
 * It proves control of that key and nothing more: it does not say who owns the key or that the evaluator is honest.
 * The hash itself must also verify, which verifyEvidence reports separately.
 */
export async function verifyEvidenceSignature(bundle: EvidenceBundle): Promise<SignatureReport> {
  if (!bundle.signature) return { present: false, valid: false, reason: 'Unsigned: the bundle proves integrity only, not who produced it.' }
  const message = evidenceSigningMessage(bundle)
  try {
    const recovered = await recoverMessageAddress({ message, signature: bundle.signature.signature as Hex })
    const valid = recovered.toLowerCase() === bundle.signature.signer.toLowerCase()
    return {
      present: true,
      valid,
      signer: bundle.signature.signer,
      recovered,
      message,
      reason: valid ? 'The signature was made by the stated signer key over this integrity hash.' : `The signature recovers to ${recovered}, not the stated signer.`,
    }
  } catch (e) {
    return { present: true, valid: false, signer: bundle.signature.signer, message, reason: `The signature could not be parsed: ${e instanceof Error ? e.message : 'invalid'}` }
  }
}

export interface BuildEvidenceParams {
  evaluation: EvaluationResult
  jobId: string
  chainId?: number | null
  contractAddress?: string | null
  source?: EvidenceBundle['source']
  runId?: string
  timestamp?: string
}

export async function buildEvidence(p: BuildEvidenceParams): Promise<EvidenceBundle> {
  const e = p.evaluation
  const body: Omit<EvidenceBundle, 'integrity'> = {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    arcpilotVersion: ARCPILOT_VERSION,
    runId: p.runId ?? newId('run'),
    source: p.source ?? 'simulation',
    jobId: p.jobId,
    chainId: p.chainId ?? null,
    contractAddress: p.contractAddress ?? null,
    deliverableHash: e.deliverableHash,
    evaluatorId: e.evaluatorId,
    evaluatorConfigVersion: e.configVersion,
    configHash: e.configHash,
    checks: e.checks,
    result: e.verdict,
    verdictReason: e.verdictReason,
    // The reason value is derived from the checks, so it can differ between runs with different outcomes.
    suggestedReason: toBytes32(await sha256Hex(canonicalize({ result: e.verdict, checks: e.checks.map((c) => [c.ruleId, c.result]), deliverableHash: e.deliverableHash, configHash: e.configHash }))),
    timestamp: p.timestamp ?? new Date().toISOString(),
  }
  return { ...body, integrity: { algorithm: 'sha256', canonicalization: 'arcpilot-c14n/1', hash: await computeIntegrityHash(body) } }
}

export interface VerificationReport {
  schemaOk: boolean
  schemaIssues: string[]
  integrityOk: boolean
  expectedHash: string | null
  actualHash: string | null
  consistencyIssues: string[]
  signature: SignatureReport
  /** True when the integrity hash and consistency checks pass and any signature present is valid. An unsigned bundle can still be ok. */
  ok: boolean
  bundle?: EvidenceBundle
}

/**
 * Recomputes the integrity hash and cross-checks the bundle's internal consistency.
 * A passing result proves the file was not altered after generation. It does NOT prove who generated it
 * (no signature) and it does NOT prove the deliverable is correct.
 */
export async function verifyEvidence(input: unknown): Promise<VerificationReport> {
  const parsed = evidenceSchema.safeParse(input)
  if (!parsed.success) {
    return {
      schemaOk: false,
      schemaIssues: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
      integrityOk: false,
      expectedHash: null,
      actualHash: null,
      consistencyIssues: [],
      signature: { present: false, valid: false, reason: 'Schema invalid.' },
      ok: false,
    }
  }
  const bundle = parsed.data as EvidenceBundle
  const actualHash = await computeIntegrityHash(bundle)
  const integrityOk = actualHash === bundle.integrity.hash
  const consistencyIssues: string[] = []
  if (bundle.schemaVersion !== EVIDENCE_SCHEMA_VERSION) consistencyIssues.push(`Unknown schema version ${bundle.schemaVersion}`)
  if (bundle.result !== 'invalid_config') {
    const allPass = bundle.checks.length > 0 && bundle.checks.every((c) => c.result === 'pass')
    if (allPass && bundle.result !== 'complete') consistencyIssues.push('All checks passed but the result is not "complete".')
    if (!allPass && bundle.result === 'complete') consistencyIssues.push('Result is "complete" although some checks did not pass.')
  }
  const ids = bundle.checks.map((c) => c.ruleId)
  if (new Set(ids).size !== ids.length) consistencyIssues.push('Duplicate rule IDs among checks.')
  const signature = await verifyEvidenceSignature(bundle)
  return {
    schemaOk: true,
    schemaIssues: [],
    integrityOk,
    expectedHash: bundle.integrity.hash,
    actualHash,
    consistencyIssues,
    signature,
    ok: integrityOk && consistencyIssues.length === 0 && (!signature.present || signature.valid),
    bundle,
  }
}

export interface EvidenceDiff {
  field: string
  a: unknown
  b: unknown
}

export function compareEvidence(a: EvidenceBundle, b: EvidenceBundle): EvidenceDiff[] {
  const out: EvidenceDiff[] = []
  const fields = ['jobId', 'chainId', 'contractAddress', 'deliverableHash', 'evaluatorId', 'evaluatorConfigVersion', 'configHash', 'result', 'verdictReason', 'arcpilotVersion'] as const
  for (const f of fields) if (canonicalize(a[f]) !== canonicalize(b[f])) out.push({ field: f, a: a[f], b: b[f] })
  const ids = new Set([...a.checks.map((c) => c.ruleId), ...b.checks.map((c) => c.ruleId)])
  for (const id of ids) {
    const ca = a.checks.find((c) => c.ruleId === id)
    const cb = b.checks.find((c) => c.ruleId === id)
    if (!ca || !cb) out.push({ field: `checks.${id}`, a: ca ? ca.result : 'absent', b: cb ? cb.result : 'absent' })
    else if (ca.result !== cb.result) out.push({ field: `checks.${id}`, a: ca.result, b: cb.result })
    else if (canonicalize(ca.actual) !== canonicalize(cb.actual)) out.push({ field: `checks.${id}.actual`, a: ca.actual, b: cb.actual })
  }
  return out
}

export function evidenceReport(b: EvidenceBundle, verification?: VerificationReport): string {
  const lines = [
    `# ArcPilot evidence report`,
    '',
    `- Run: ${b.runId} (${b.source})`,
    `- Generated: ${b.timestamp}`,
    `- Job: ${b.jobId}${b.chainId ? ` on chain ${b.chainId}` : ''}${b.contractAddress ? ` at ${b.contractAddress}` : ''}`,
    `- Evaluator: ${b.evaluatorId} (config v${b.evaluatorConfigVersion}, hash ${b.configHash})`,
    `- Deliverable SHA-256: ${b.deliverableHash}`,
    `- Result: **${b.result}**`,
    `- Verdict reason: ${b.verdictReason}`,
    `- Suggested bytes32 reason: ${b.suggestedReason}`,
    `- Integrity hash: ${b.integrity.hash}`,
  ]
  if (verification) lines.push(`- Integrity verified: ${verification.integrityOk ? 'yes' : 'NO'}`)
  if (verification) lines.push(`- Signature: ${verification.signature.present ? (verification.signature.valid ? `valid, signer ${verification.signature.signer}` : `INVALID (${verification.signature.reason})`) : 'none (unsigned)'}`)
  lines.push('', '## Checks', '', '| Rule | Result | Expected | Actual | Explanation |', '|---|---|---|---|---|')
  const cell = (v: unknown) => canonicalize(v).replace(/\|/g, '\\|').slice(0, 120)
  for (const c of b.checks) lines.push(`| ${c.ruleId} (v${c.version}) ${c.label} | ${c.result.toUpperCase()} | ${cell(c.expected)} | ${cell(c.actual)} | ${c.explanation.replace(/\|/g, '\\|')} |`)
  lines.push(
    '',
    '## Limits of this evidence',
    '',
    '- The integrity hash proves the bundle was not modified after it was generated. It does not prove who produced it. A signature, when present, proves control of one key and nothing about who owns it.',
    '- Deterministic checks do not establish that the deliverable is factually accurate or of good quality.',
  )
  return lines.join('\n')
}


export type BindingStatus = 'pass' | 'warn' | 'fail'

export interface BindingCheck {
  id: string
  label: string
  status: BindingStatus
  detail: string
}

/** The on-chain facts a bundle is compared with. Built from a read-only job lookup. */
export interface ChainJobFacts {
  chainId: number
  contract: string
  jobId: string
  state: string
  evaluator: string
  events: Array<{ name: string; args: Record<string, unknown> }>
}

const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'bigint' || typeof v === 'number' ? String(v) : '')
const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Compares an evidence bundle with what the chain says about the job. Nothing here is a transaction.
 * 'fail' means the bundle contradicts the chain. 'warn' means the chain cannot confirm it (for example the contract
 * stores a commitment with a different hash function, or no verdict has been recorded yet).
 */
export function bindEvidenceToJob(bundle: EvidenceBundle, chain: ChainJobFacts, signature?: SignatureReport): BindingCheck[] {
  const out: BindingCheck[] = []
  const add = (id: string, label: string, status: BindingStatus, detail: string) => out.push({ id, label, status, detail })

  if (bundle.chainId === null) add('chain', 'Chain', 'warn', 'The bundle does not name a chain, so it is not bound to one.')
  else add('chain', 'Chain', bundle.chainId === chain.chainId ? 'pass' : 'fail', bundle.chainId === chain.chainId ? `Both say chain ${chain.chainId}.` : `Bundle says chain ${bundle.chainId}, the lookup used ${chain.chainId}.`)

  if (!bundle.contractAddress) add('contract', 'Contract', 'warn', 'The bundle does not name a contract.')
  else add('contract', 'Contract', eq(bundle.contractAddress, chain.contract) ? 'pass' : 'fail', eq(bundle.contractAddress, chain.contract) ? 'Same contract address.' : `Bundle says ${bundle.contractAddress}, the lookup used ${chain.contract}.`)

  add('job', 'Job ID', bundle.jobId === chain.jobId ? 'pass' : 'fail', bundle.jobId === chain.jobId ? `Both say job ${chain.jobId}.` : `Bundle says job ${bundle.jobId}, the lookup used ${chain.jobId}.`)

  const expectedState = bundle.result === 'complete' ? 'Completed' : bundle.result === 'reject' ? 'Rejected' : null
  if (!expectedState) add('state', 'Verdict vs job state', 'warn', 'The bundle has no complete or reject verdict to compare.')
  else if (chain.state === expectedState) add('state', 'Verdict vs job state', 'pass', `The bundle says ${bundle.result} and the job is ${chain.state}.`)
  else if (['Open', 'Funded', 'Submitted'].includes(chain.state)) add('state', 'Verdict vs job state', 'warn', `The job is still ${chain.state}; no verdict has been recorded onchain yet.`)
  else add('state', 'Verdict vs job state', 'fail', `The bundle says ${bundle.result} but the job is ${chain.state}.`)

  const submitted = chain.events.find((e) => e.name === 'JobSubmitted')
  const commitment = submitted ? str(submitted.args.deliverable).toLowerCase() : ''
  if (!submitted) add('deliverable', 'Deliverable commitment', 'warn', 'No JobSubmitted event was found in the scanned range.')
  else if (commitment === `0x${bundle.deliverableHash}`) add('deliverable', 'Deliverable commitment', 'pass', 'The onchain commitment equals the bundle deliverable SHA-256.')
  else add('deliverable', 'Deliverable commitment', 'warn', `The onchain commitment ${commitment || '(empty)'} differs from the bundle SHA-256. The contract stores whatever bytes32 the provider sent (for example a keccak256 or a CID), so this does not prove a mismatch.`)

  const closing = chain.events.find((e) => e.name === 'JobCompleted' || e.name === 'JobRejected')
  const reason = closing ? str(closing.args.reason).toLowerCase() : ''
  if (!closing) add('reason', 'Recorded reason', 'warn', 'No JobCompleted or JobRejected event was found in the scanned range.')
  else if (reason === bundle.suggestedReason.toLowerCase()) add('reason', 'Recorded reason', 'pass', 'The reason stored onchain equals the bundle suggestedReason.')
  else if (/^0x0+$/.test(reason)) add('reason', 'Recorded reason', 'warn', 'The evaluator recorded an empty reason, so nothing links the verdict to this bundle.')
  else add('reason', 'Recorded reason', 'warn', 'The evaluator recorded a different reason value than this bundle suggests.')

  if (!signature || !signature.present) add('signature', 'Evaluator signature', 'warn', 'The bundle is unsigned, so nothing ties it to the job evaluator.')
  else if (!signature.valid) add('signature', 'Evaluator signature', 'fail', signature.reason)
  else if (signature.signer && eq(signature.signer, chain.evaluator)) add('signature', 'Evaluator signature', 'pass', 'Signed by the key of the evaluator address on this job.')
  else add('signature', 'Evaluator signature', 'fail', `Signed by ${signature.signer}, which is not the job evaluator ${chain.evaluator}.`)
  return out
}
