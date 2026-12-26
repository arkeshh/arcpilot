import { z } from 'zod'
import type { EvaluatorConfig, Rule } from './types'

/** Per-type rule configuration schemas. The engine only ever interprets these declarative shapes. */
export const ruleConfigSchemas = {
  json_schema: z.object({ schema: z.record(z.string(), z.unknown()) }),
  required_fields: z.object({ fields: z.array(z.string().min(1)).min(1) }),
  min_array_items: z.object({ path: z.string().min(1), min: z.number().int().min(0) }),
  file_manifest: z.object({
    path: z.string().min(1),
    requiredFiles: z.array(z.string()).default([]),
    requireHashes: z.boolean().default(true),
  }),
  sha256_match: z.object({
    source: z.enum(['declared', 'fixed']),
    expectedHash: z.string().optional(),
  }),
  file_format: z.object({
    rawFormat: z.enum(['json', 'csv', 'text', 'markdown']).optional(),
    manifestPath: z.string().optional(),
    allowedExtensions: z.array(z.string()).optional(),
  }),
  expected_value: z.object({
    path: z.string().min(1),
    operator: z.enum(['equals', 'not_equals', 'contains', 'gte', 'lte', 'starts_with', 'one_of']),
    value: z.unknown(),
  }),
  deadline: z.object({
    mode: z.enum(['absolute', 'before_expiry']),
    deadline: z.number().int().optional(),
    secondsBeforeExpiry: z.number().int().min(0).optional(),
  }),
  job_expiry: z.object({ minBufferSeconds: z.number().int().min(0).default(0) }),
  submission_metadata: z.object({
    requiredKeys: z.array(z.string()).default([]),
    allowedMimeTypes: z.array(z.string()).optional(),
    maxSizeBytes: z.number().int().min(0).optional(),
  }),
} as const

export type RuleConfigMap = { [K in keyof typeof ruleConfigSchemas]: z.infer<(typeof ruleConfigSchemas)[K]> }

export const ruleSchema = z.object({
  id: z.string().min(1).max(64),
  type: z.enum(Object.keys(ruleConfigSchemas) as [keyof typeof ruleConfigSchemas, ...(keyof typeof ruleConfigSchemas)[]]),
  version: z.number().int().min(1),
  label: z.string().min(1).max(120),
  config: z.record(z.string(), z.unknown()),
})

export const evaluatorConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  description: z.string().default(''),
  version: z.number().int().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  templateId: z.string().optional(),
  rules: z.array(ruleSchema).min(1, 'An evaluator needs at least one rule'),
})

export interface ConfigIssue {
  ruleId?: string
  path: string
  message: string
}

function formatPath(path: ReadonlyArray<PropertyKey>): string {
  return path.map(String).join('.')
}

/** Parse the config of one rule with the schema for its type. */
export function parseRuleConfig(rule: Pick<Rule, 'type' | 'config'>):
  | { ok: true; config: Record<string, unknown> }
  | { ok: false; issues: ConfigIssue[] } {
  const schema = ruleConfigSchemas[rule.type]
  if (!schema) return { ok: false, issues: [{ path: 'type', message: `Unknown rule type "${String(rule.type)}"` }] }
  const parsed = schema.safeParse(rule.config)
  if (parsed.success) return { ok: true, config: parsed.data }
  return { ok: false, issues: parsed.error.issues.map((i) => ({ path: formatPath(i.path), message: i.message })) }
}

/**
 * Schemas are evaluated against untrusted deliverables, so keywords that can be abused to stall the evaluator
 * (catastrophic regex backtracking, quadratic uniqueness checks) or to reach outside the schema (remote $ref) are refused.
 */
const BLOCKED_KEYWORDS: Record<string, string> = {
  pattern: '"pattern" is disabled: untrusted deliverables can trigger catastrophic regex backtracking',
  patternProperties: '"patternProperties" is disabled: untrusted deliverables can trigger catastrophic regex backtracking',
  uniqueItems: '"uniqueItems" is disabled: it is quadratic on large arrays of untrusted input',
  $async: '"$async" is not supported',
  $dynamicRef: '"$dynamicRef" is not supported',
}

export function findDisallowedSchemaKeywords(schema: unknown, depth = 0, out: string[] = []): string[] {
  if (depth > 64 || out.length > 20 || schema === null || typeof schema !== 'object') return out
  if (Array.isArray(schema)) {
    for (const item of schema) findDisallowedSchemaKeywords(item, depth + 1, out)
    return out
  }
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    const blocked = Object.prototype.hasOwnProperty.call(BLOCKED_KEYWORDS, key) ? BLOCKED_KEYWORDS[key] : undefined
    if (blocked && !out.includes(blocked)) out.push(blocked)
    if (key === '$ref' && (typeof value !== 'string' || !value.startsWith('#'))) {
      const m = 'only local "$ref" values starting with "#" are allowed (no remote references)'
      if (!out.includes(m)) out.push(m)
    }
    findDisallowedSchemaKeywords(value, depth + 1, out)
  }
  return out
}

/** Validate a whole evaluator configuration: shape, per-type rule configs, unique rule IDs, semantic checks. */
export function validateEvaluatorConfig(input: unknown): { ok: boolean; issues: ConfigIssue[]; config?: EvaluatorConfig } {
  const shape = evaluatorConfigSchema.safeParse(input)
  if (!shape.success) {
    return { ok: false, issues: shape.error.issues.map((i) => ({ path: formatPath(i.path), message: i.message })) }
  }
  const config = shape.data
  const issues: ConfigIssue[] = []
  const seen = new Set<string>()
  for (const rule of config.rules) {
    if (seen.has(rule.id)) issues.push({ ruleId: rule.id, path: 'rules', message: `Duplicate rule ID "${rule.id}"` })
    seen.add(rule.id)
    const parsed = parseRuleConfig(rule)
    if (!parsed.ok) {
      for (const i of parsed.issues) issues.push({ ruleId: rule.id, path: `${rule.id}.${i.path}`, message: i.message })
      continue
    }
    const c = parsed.config
    if (rule.type === 'sha256_match' && c.source === 'fixed' && !/^(0x)?[0-9a-fA-F]{64}$/.test((typeof c.expectedHash === 'string' ? c.expectedHash : ''))) {
      issues.push({ ruleId: rule.id, path: `${rule.id}.expectedHash`, message: 'A fixed SHA-256 rule needs a 64-character hex expectedHash' })
    }
    if (rule.type === 'deadline') {
      if (c.mode === 'absolute' && typeof c.deadline !== 'number') {
        issues.push({ ruleId: rule.id, path: `${rule.id}.deadline`, message: 'Absolute mode needs a unix-seconds deadline' })
      }
      if (c.mode === 'before_expiry' && typeof c.secondsBeforeExpiry !== 'number') {
        issues.push({ ruleId: rule.id, path: `${rule.id}.secondsBeforeExpiry`, message: 'before_expiry mode needs secondsBeforeExpiry' })
      }
    }
    if (rule.type === 'json_schema') {
      for (const msg of findDisallowedSchemaKeywords(c.schema)) issues.push({ ruleId: rule.id, path: `${rule.id}.schema`, message: msg })
    }
  }
  return { ok: issues.length === 0, issues, config }
}
