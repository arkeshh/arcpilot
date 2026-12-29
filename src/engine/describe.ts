import { parseRuleConfig, type RuleConfigMap } from './schemas'
import type { EvaluatorConfig, Rule } from './types'

const list = (items: string[]) => items.map((i) => `"${i}"`).join(', ')
const hours = (seconds: number) => (seconds % 3600 === 0 ? `${seconds / 3600} hour${seconds === 3600 ? '' : 's'}` : `${seconds} seconds`)
const OPERATORS: Record<RuleConfigMap['expected_value']['operator'], string> = {
  equals: 'must equal',
  not_equals: 'must not equal',
  contains: 'must contain',
  gte: 'must be at least',
  lte: 'must be at most',
  starts_with: 'must start with',
  one_of: 'must be one of',
}

/** One plain-English sentence for a rule, so a reviewer who does not read JSON can check what is enforced. */
export function describeRule(rule: Rule): string {
  const parsed = parseRuleConfig(rule)
  if (!parsed.ok) return `This rule's settings are invalid (${parsed.issues[0]?.message ?? 'unknown problem'}), so it cannot run.`
  const c = parsed.config
  switch (rule.type) {
    case 'json_schema': {
      const s = (c as RuleConfigMap['json_schema']).schema
      const required = Array.isArray(s.required) ? (s.required as unknown[]).filter((x): x is string => typeof x === 'string') : []
      return `The deliverable must be valid against a JSON Schema${typeof s.type === 'string' ? ` of type ${s.type}` : ''}${required.length ? ` that requires ${list(required)}` : ''}.`
    }
    case 'required_fields':
      return `The deliverable must contain a non-empty value for each of: ${list((c as RuleConfigMap['required_fields']).fields)}.`
    case 'min_array_items': {
      const m = c as RuleConfigMap['min_array_items']
      return `"${m.path}" must be a list with at least ${m.min} item${m.min === 1 ? '' : 's'}. Items are counted, not read.`
    }
    case 'file_manifest': {
      const m = c as RuleConfigMap['file_manifest']
      return `The file list at "${m.path}" must be well formed${m.requireHashes ? ', with a SHA-256 for every file' : ''}${m.requiredFiles.length ? `, and must include ${list(m.requiredFiles)}` : ''}.`
    }
    case 'sha256_match': {
      const m = c as RuleConfigMap['sha256_match']
      return m.source === 'declared'
        ? 'The SHA-256 the provider declared must equal the SHA-256 of the deliverable bytes.'
        : `The SHA-256 of the deliverable must equal ${m.expectedHash ?? '(no hash set yet)'}.`
    }
    case 'file_format': {
      const m = c as RuleConfigMap['file_format']
      const parts: string[] = []
      if (m.rawFormat) parts.push(`the deliverable must be valid ${m.rawFormat}`)
      if (m.allowedExtensions?.length) parts.push(`files${m.manifestPath ? ` listed at "${m.manifestPath}"` : ''} must end in ${list(m.allowedExtensions)}`)
      return parts.length ? `${parts.join('; ')[0].toUpperCase()}${parts.join('; ').slice(1)}.` : 'No format is being checked yet.'
    }
    case 'expected_value': {
      const m = c as RuleConfigMap['expected_value']
      return `"${m.path}" ${OPERATORS[m.operator]} ${JSON.stringify(m.value)}. Text comparisons are case-sensitive.`
    }
    case 'deadline': {
      const m = c as RuleConfigMap['deadline']
      if (m.mode === 'before_expiry') return `The submission must arrive at least ${hours(m.secondsBeforeExpiry ?? 0)} before the job expires (the deadline is inclusive).`
      return m.deadline === undefined ? 'No deadline is set yet.' : `The submission must arrive by ${new Date(m.deadline * 1000).toISOString()} (inclusive).`
    }
    case 'job_expiry': {
      const m = c as RuleConfigMap['job_expiry']
      return `The submission and the evaluation must both happen before the job expires${m.minBufferSeconds ? `, leaving at least ${hours(m.minBufferSeconds)} spare` : ''}.`
    }
    case 'submission_metadata': {
      const m = c as RuleConfigMap['submission_metadata']
      const parts: string[] = []
      if (m.requiredKeys.length) parts.push(`must include ${list(m.requiredKeys)}`)
      if (m.allowedMimeTypes?.length) parts.push(`must use one of the MIME types ${list(m.allowedMimeTypes)}`)
      if (m.maxSizeBytes !== undefined) parts.push(`must be at most ${m.maxSizeBytes} bytes`)
      return parts.length ? `The submission metadata ${parts.join(', and ')}.` : 'No metadata is being checked yet.'
    }
    default:
      return 'Unknown rule type.'
  }
}

export function describeConfig(config: EvaluatorConfig): string[] {
  return config.rules.map((r) => `${r.label}: ${describeRule(r)}`)
}
