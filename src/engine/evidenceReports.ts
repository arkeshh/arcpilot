import { canonicalize } from './hash'
import type { FileCheckReport } from './evidenceFiles'
import type { BindingCheck, VerificationReport } from './evidence'
import { ARCPILOT_VERSION, type EvidenceBundle } from './types'

/**
 * Downloadable reports about an evidence bundle.
 *
 * 1. Verification report: a full, reproducible record of what was checked and what was found.
 * 2. Share-safe report: the same conclusions with the private parts removed, for sending to
 *    someone who only needs the outcome. Its redactions are listed inside the report itself.
 */

export const LIMITS_TEXT = [
  'An integrity check shows the bundle bytes were not changed after the bundle was made. It does not show who made it.',
  'A valid signature shows that someone who controls one key signed the bundle. It does not show who owns that key.',
  'Matching a deliverable hash shows a file is byte-identical to the one the bundle was made for. It says nothing about whether the file is correct or good.',
  'Deterministic checks do not establish that a deliverable is factually accurate or of good quality.',
]

export interface ReportExtras {
  binding?: BindingCheck[]
  files?: FileCheckReport
  generatedAt?: string
}

export interface VerificationReportDoc {
  schema: 'arcpilot.verification-report/1'
  generatedAt: string
  arcpilotVersion: string
  reproduce: string
  bundle: { runId: string; schemaVersion: string; result: string; verdictReason: string; jobId: string; chainId: number | null; contractAddress: string | null; evaluatorId: string; configVersion: number; configHash: string; deliverableHash: string; timestamp: string }
  integrity: { algorithm: string; stored: string | null; recomputed: string | null; matches: boolean }
  schema_: { valid: boolean; issues: string[] }
  consistency: string[]
  signature: { present: boolean; valid: boolean | null; signer: string | null; reason: string | null }
  checks: Array<{ ruleId: string; type: string; version: number; label: string; result: string; expected: unknown; actual: unknown; explanation: string }>
  binding: BindingCheck[] | null
  files: FileCheckReport | null
  overall: 'verified' | 'failed'
  limits: string[]
}

export function buildVerificationReport(bundle: EvidenceBundle, ver: VerificationReport, extras: ReportExtras = {}): VerificationReportDoc {
  const filesBad = extras.files ? !extras.files.ok : false
  const bindingBad = extras.binding ? extras.binding.some((c) => c.status === 'fail') : false
  return {
    schema: 'arcpilot.verification-report/1',
    generatedAt: extras.generatedAt ?? new Date().toISOString(),
    arcpilotVersion: ARCPILOT_VERSION,
    reproduce: 'Save the evidence JSON and run: bun run cli verify-evidence <file>. The integrity hash is the SHA-256 of the bundle without its integrity and signature fields, serialized with keys sorted.',
    bundle: { runId: bundle.runId, schemaVersion: bundle.schemaVersion, result: bundle.result, verdictReason: bundle.verdictReason, jobId: bundle.jobId, chainId: bundle.chainId ?? null, contractAddress: bundle.contractAddress ?? null, evaluatorId: bundle.evaluatorId, configVersion: bundle.evaluatorConfigVersion, configHash: bundle.configHash, deliverableHash: bundle.deliverableHash, timestamp: bundle.timestamp },
    integrity: { algorithm: 'sha256', stored: ver.expectedHash ?? null, recomputed: ver.actualHash ?? null, matches: ver.integrityOk },
    schema_: { valid: ver.schemaOk, issues: ver.schemaIssues },
    consistency: ver.consistencyIssues,
    signature: { present: ver.signature.present, valid: ver.signature.present ? ver.signature.valid : null, signer: ver.signature.signer ?? null, reason: ver.signature.reason ?? null },
    checks: bundle.checks.map((c) => ({ ruleId: c.ruleId, type: c.type, version: c.version, label: c.label, result: c.result, expected: c.expected, actual: c.actual, explanation: c.explanation })),
    binding: extras.binding ?? null,
    files: extras.files ?? null,
    overall: ver.ok && !filesBad && !bindingBad ? 'verified' : 'failed',
    limits: LIMITS_TEXT,
  }
}

const cell = (v: unknown, n = 100) => canonicalize(v).replace(/\|/g, '\\|').slice(0, n)

export function verificationReportMarkdown(d: VerificationReportDoc): string {
  const l: string[] = [
    '# ArcPilot verification report',
    '',
    `- Generated: ${d.generatedAt} by ArcPilot ${d.arcpilotVersion}`,
    `- Overall: **${d.overall.toUpperCase()}**`,
    `- Bundle: ${d.bundle.runId} (schema ${d.bundle.schemaVersion})`,
    `- Job: ${d.bundle.jobId}${d.bundle.chainId ? ` on chain ${d.bundle.chainId}` : ''}${d.bundle.contractAddress ? ` at ${d.bundle.contractAddress}` : ''}`,
    `- Result recorded in the bundle: ${d.bundle.result} (${d.bundle.verdictReason})`,
    `- Deliverable SHA-256: ${d.bundle.deliverableHash}`,
    `- Evaluator: ${d.bundle.evaluatorId} v${d.bundle.configVersion}, config hash ${d.bundle.configHash}`,
    '',
    '## Integrity',
    '',
    `- Stored hash: ${d.integrity.stored ?? 'none'}`,
    `- Recomputed hash: ${d.integrity.recomputed ?? 'not computed'}`,
    `- Match: **${d.integrity.matches ? 'yes' : 'NO'}**`,
    `- Schema valid: ${d.schema_.valid ? 'yes' : `NO (${d.schema_.issues.join('; ')})`}`,
    ...d.consistency.map((c) => `- Consistency problem: ${c}`),
    '',
    '## Signature',
    '',
    d.signature.present ? `- ${d.signature.valid ? 'Valid' : 'INVALID'}${d.signature.signer ? `, signer ${d.signature.signer}` : ''}${d.signature.reason ? ` (${d.signature.reason})` : ''}` : '- Unsigned',
  ]
  if (d.binding) {
    l.push('', '## Comparison with an inspected onchain job', '', '| Check | Status | Detail |', '|---|---|---|')
    for (const c of d.binding) l.push(`| ${c.label} | ${c.status.toUpperCase()} | ${c.detail.replace(/\|/g, '\\|')} |`)
  }
  if (d.files) {
    l.push('', '## Files', '', `- Manifest: "${d.files.manifestPath}" with ${d.files.manifestEntries} entries. Deliverable hash ${d.files.deliverableMatchesBundle === null ? 'not compared' : d.files.deliverableMatchesBundle ? 'matches the bundle' : 'does NOT match the bundle'}.`)
    if (d.files.error) l.push(`- Could not check files: ${d.files.error}`)
    else {
      l.push(`- Verified ${d.files.counts.verified}, corrupted ${d.files.counts.corrupted}, missing ${d.files.counts.missing}, ambiguous ${d.files.counts.ambiguous}, invalid entries ${d.files.counts['invalid-entry']}, unexpected ${d.files.counts.unexpected}.`, '', '| Path | Status | Detail |', '|---|---|---|')
      for (const e of d.files.entries) l.push(`| ${e.path.replace(/\|/g, '\\|')} | ${e.status.toUpperCase()} | ${e.detail.replace(/\|/g, '\\|')} |`)
    }
  }
  l.push('', '## Rule results', '', '| Rule | Result | Expected | Actual | Explanation |', '|---|---|---|---|---|')
  for (const c of d.checks) l.push(`| ${c.ruleId} (v${c.version}) ${c.label} | ${c.result.toUpperCase()} | ${cell(c.expected)} | ${cell(c.actual)} | ${c.explanation.replace(/\|/g, '\\|')} |`)
  l.push('', '## How to reproduce', '', d.reproduce, '', '## Limits', '', ...d.limits.map((x) => `- ${x}`))
  return l.join('\n')
}

// ---------------------------------------------------------------------------------------------------------------------------------

export interface ShareOptions {
  /** Replace every 20-byte address with a stable placeholder (address-1, address-2, ...). */
  redactAddresses: boolean
  /** Drop the expected and actual values of each rule, which can echo deliverable content. */
  omitValues: boolean
  /** Drop rule explanations, which can quote deliverable content. */
  omitExplanations: boolean
  /** Use rule ids instead of rule labels. */
  omitLabels: boolean
}

export const DEFAULT_SHARE_OPTIONS: ShareOptions = { redactAddresses: true, omitValues: true, omitExplanations: true, omitLabels: false }

export interface ShareReportDoc {
  schema: 'arcpilot.share-report/1'
  generatedAt: string
  arcpilotVersion: string
  result: string
  overall: 'verified' | 'failed'
  counts: { rules: number; passed: number; failed: number; errored: number }
  integrity: { checked: boolean; matches: boolean; originalIntegrityHash: string | null; note: string }
  signature: { present: boolean; valid: boolean | null }
  deliverableHash: string
  configHash: string
  job: { id: string; chainId: number | null; contract: string | null }
  rules: Array<{ ruleId: string; type: string; result: string; label?: string; expected?: unknown; actual?: unknown; explanation?: string }>
  files?: { manifestEntries: number; verified: number; corrupted: number; missing: number; ambiguous: number; unexpected: number; invalidEntries: number }
  redactions: string[]
  limits: string[]
}

const ADDRESS = /\b0x[0-9a-fA-F]{40}\b/g

export function buildShareReport(bundle: EvidenceBundle, ver: VerificationReport, options: ShareOptions = DEFAULT_SHARE_OPTIONS, extras: ReportExtras = {}): ShareReportDoc {
  const redactions: string[] = ['The stored label you gave this bundle and the evidence file itself are not included.', 'No deliverable content and no file names are included, only hashes.']
  if (options.omitValues) redactions.push('Expected and actual values of each rule were removed.')
  if (options.omitExplanations) redactions.push('Rule explanations were removed.')
  if (options.omitLabels) redactions.push('Rule labels were replaced by rule ids.')
  if (options.redactAddresses) redactions.push('Wallet and contract addresses were replaced by placeholders.')
  const doc: ShareReportDoc = {
    schema: 'arcpilot.share-report/1',
    generatedAt: extras.generatedAt ?? new Date().toISOString(),
    arcpilotVersion: ARCPILOT_VERSION,
    result: bundle.result,
    overall: ver.ok && !(extras.files && !extras.files.ok) ? 'verified' : 'failed',
    counts: { rules: bundle.checks.length, passed: bundle.checks.filter((c) => c.result === 'pass').length, failed: bundle.checks.filter((c) => c.result === 'fail').length, errored: bundle.checks.filter((c) => c.result === 'error').length },
    integrity: { checked: ver.schemaOk, matches: ver.integrityOk, originalIntegrityHash: ver.expectedHash ?? null, note: 'This report is a redacted copy and cannot be re-verified on its own. The hash belongs to the original bundle, which only the person who shared this report holds.' },
    signature: { present: ver.signature.present, valid: ver.signature.present ? ver.signature.valid : null },
    deliverableHash: bundle.deliverableHash,
    configHash: bundle.configHash,
    job: { id: bundle.jobId, chainId: bundle.chainId ?? null, contract: bundle.contractAddress ?? null },
    rules: bundle.checks.map((c) => ({
      ruleId: c.ruleId, type: c.type, result: c.result,
      ...(options.omitLabels ? {} : { label: c.label }),
      ...(options.omitValues ? {} : { expected: c.expected, actual: c.actual }),
      ...(options.omitExplanations ? {} : { explanation: c.explanation }),
    })),
    ...(extras.files && !extras.files.error ? { files: { manifestEntries: extras.files.manifestEntries, verified: extras.files.counts.verified, corrupted: extras.files.counts.corrupted, missing: extras.files.counts.missing, ambiguous: extras.files.counts.ambiguous, unexpected: extras.files.counts.unexpected, invalidEntries: extras.files.counts['invalid-entry'] } } : {}),
    redactions,
    limits: LIMITS_TEXT,
  }
  if (!options.redactAddresses) return doc
  const seen = new Map<string, string>()
  const placeholder = (a: string) => { const k = a.toLowerCase(); if (!seen.has(k)) seen.set(k, `[address-${seen.size + 1}]`); return seen.get(k)! }
  return JSON.parse(JSON.stringify(doc).replace(ADDRESS, placeholder)) as ShareReportDoc
}

export function shareReportMarkdown(d: ShareReportDoc): string {
  const l = [
    '# ArcPilot evidence summary (shareable)',
    '',
    `- Generated: ${d.generatedAt} by ArcPilot ${d.arcpilotVersion}`,
    `- Overall: **${d.overall.toUpperCase()}**. Recorded result: ${d.result}`,
    `- Rules: ${d.counts.rules} total, ${d.counts.passed} passed, ${d.counts.failed} failed, ${d.counts.errored} errored`,
    `- Integrity of the original bundle: ${d.integrity.checked ? (d.integrity.matches ? 'verified' : 'FAILED') : 'not checked'}. ${d.integrity.note}`,
    `- Signature: ${d.signature.present ? (d.signature.valid ? 'valid' : 'INVALID') : 'unsigned'}`,
    `- Deliverable SHA-256: ${d.deliverableHash}`,
    `- Evaluator config hash: ${d.configHash}`,
    `- Job: ${d.job.id}${d.job.chainId ? ` on chain ${d.job.chainId}` : ''}${d.job.contract ? ` at ${d.job.contract}` : ''}`,
  ]
  if (d.files) l.push(`- Files: ${d.files.manifestEntries} listed; verified ${d.files.verified}, corrupted ${d.files.corrupted}, missing ${d.files.missing}, ambiguous ${d.files.ambiguous}, unexpected ${d.files.unexpected}`)
  l.push('', '## Rules', '', '| Rule | Type | Result |', '|---|---|---|')
  for (const r of d.rules) l.push(`| ${(r.label ?? r.ruleId).replace(/\|/g, '\\|')} | ${r.type} | ${r.result.toUpperCase()} |`)
  l.push('', '## What was removed from this copy', '', ...d.redactions.map((r) => `- ${r}`), '', '## Limits', '', ...d.limits.map((x) => `- ${x}`))
  return l.join('\n')
}
