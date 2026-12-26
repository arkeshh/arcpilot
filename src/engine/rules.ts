import Ajv, { type ValidateFunction } from 'ajv'
import addFormats from 'ajv-formats'
import { canonicalize, normalizeHash, sha256Hex } from './hash'
import { parseRuleConfig, type RuleConfigMap } from './schemas'
import type { EvalContext, Rule, RuleResult } from './types'

export const MAX_DELIVERABLE_BYTES = 1_000_000

type Parsed = { ok: true; value: unknown } | { ok: false; error: string }

export function parseJson(raw: string): Parsed {
  if (raw.length > MAX_DELIVERABLE_BYTES) return { ok: false, error: `Deliverable exceeds ${MAX_DELIVERABLE_BYTES} bytes` }
  try {
    return { ok: true, value: JSON.parse(raw) as unknown }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Invalid JSON' }
  }
}

/** Resolve "a.b[0].c" or "a.b.0.c" (optionally prefixed with "$.") against a parsed value. */
export function getPath(root: unknown, path: string): { found: boolean; value: unknown } {
  const parts = path
    .replace(/^\$\.?/, '')
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter((p) => p.length > 0)
  let cur: unknown = root
  for (const part of parts) {
    if (cur === null || typeof cur !== 'object') return { found: false, value: undefined }
    if (Array.isArray(cur)) {
      const idx = Number(part)
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return { found: false, value: undefined }
      cur = cur[idx]
    } else {
      if (!Object.prototype.hasOwnProperty.call(cur, part)) return { found: false, value: undefined }
      cur = (cur as Record<string, unknown>)[part]
    }
  }
  return { found: true, value: cur }
}

/** "Present" means the key exists and is not null, an empty string, or an empty array. */
function isPresent(v: { found: boolean; value: unknown }): boolean {
  if (!v.found || v.value === null || v.value === undefined) return false
  if (typeof v.value === 'string' && v.value.trim() === '') return false
  if (Array.isArray(v.value) && v.value.length === 0) return false
  return true
}

const iso = (unix: number) => new Date(unix * 1000).toISOString()

const ajv = new Ajv({ allErrors: true, strict: false, loadSchema: undefined })
addFormats(ajv)
const validatorCache = new Map<string, ValidateFunction>()

function getValidator(schema: Record<string, unknown>): ValidateFunction {
  const key = canonicalize(schema)
  let v = validatorCache.get(key)
  if (!v) {
    v = ajv.compile(schema)
    validatorCache.set(key, v)
  }
  return v
}

function base(rule: Rule): Pick<RuleResult, 'ruleId' | 'type' | 'version' | 'label' | 'config'> {
  return { ruleId: rule.id, type: rule.type, version: rule.version, label: rule.label, config: rule.config }
}

const pass = (rule: Rule, expected: unknown, actual: unknown, explanation: string): RuleResult => ({ ...base(rule), expected, actual, result: 'pass', explanation })
const fail = (rule: Rule, expected: unknown, actual: unknown, explanation: string): RuleResult => ({ ...base(rule), expected, actual, result: 'fail', explanation })
const outcome = (ok: boolean, rule: Rule, expected: unknown, actual: unknown, okMsg: string, failMsg: string): RuleResult =>
  ok ? pass(rule, expected, actual, okMsg) : fail(rule, expected, actual, failMsg)

function extension(path: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(path)
  return m ? m[1].toLowerCase() : ''
}

function checkFormat(raw: string, format: string): { ok: boolean; detail: string } {
  switch (format) {
    case 'json': {
      const p = parseJson(raw)
      return p.ok ? { ok: true, detail: 'valid JSON' } : { ok: false, detail: `invalid JSON (${p.error})` }
    }
    case 'csv': {
      const lines = raw.split(/\r?\n/).filter((l) => l.trim() !== '')
      if (lines.length < 2) return { ok: false, detail: 'CSV needs a header row and at least one data row' }
      const cols = lines[0].split(',').length
      const bad = lines.findIndex((l) => l.split(',').length !== cols)
      return bad === -1 ? { ok: true, detail: `${lines.length} rows, ${cols} columns` } : { ok: false, detail: `row ${bad + 1} has a different column count than the header` }
    }
    case 'markdown':
      return /^#{1,6}\s+\S/m.test(raw) ? { ok: true, detail: 'markdown heading found' } : { ok: false, detail: 'no markdown heading found' }
    default:
      return raw.trim() !== '' ? { ok: true, detail: 'non-empty text' } : { ok: false, detail: 'empty text' }
  }
}

function compare(op: string, actual: unknown, expected: unknown): boolean {
  switch (op) {
    case 'equals':
      return canonicalize(actual) === canonicalize(expected)
    case 'not_equals':
      return canonicalize(actual) !== canonicalize(expected)
    case 'contains':
      if (typeof actual === 'string') return actual.includes(String(expected))
      if (Array.isArray(actual)) return actual.some((v) => canonicalize(v) === canonicalize(expected))
      return false
    case 'starts_with':
      return typeof actual === 'string' && actual.startsWith(String(expected))
    case 'gte':
      return typeof actual === 'number' && typeof expected === 'number' && actual >= expected
    case 'lte':
      return typeof actual === 'number' && typeof expected === 'number' && actual <= expected
    case 'one_of':
      return Array.isArray(expected) && expected.some((v) => canonicalize(v) === canonicalize(actual))
    default:
      return false
  }
}

/** Run one rule. Never throws: a broken rule becomes an `error` result with an explanation. */
export async function runRule(rule: Rule, ctx: EvalContext, parsed: Parsed): Promise<RuleResult> {
  const cfgParsed = parseRuleConfig(rule)
  if (!cfgParsed.ok) {
    return { ...base(rule), expected: 'valid rule configuration', actual: cfgParsed.issues, result: 'error', explanation: `Rule configuration is invalid: ${cfgParsed.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}` }
  }
  const cfg = <K extends keyof RuleConfigMap>(_t: K): RuleConfigMap[K] => cfgParsed.config as RuleConfigMap[K]
  const needsJson = ['json_schema', 'required_fields', 'min_array_items', 'file_manifest', 'expected_value'].includes(rule.type)
  if (needsJson && !parsed.ok) {
    return fail(rule, 'deliverable is valid JSON', `not parseable: ${parsed.error}`, `Deliverable could not be parsed as JSON (${parsed.error}), so this check cannot pass.`)
  }
  const json = parsed.ok ? parsed.value : undefined

  try {
    switch (rule.type) {
      case 'json_schema': {
        const c = cfg('json_schema')
        const validate = getValidator(c.schema)
        const ok = validate(json)
        const errors = (validate.errors ?? []).map((e) => `${e.instancePath || '(root)'} ${e.message ?? 'invalid'}`)
        return outcome(ok, rule, 'document conforms to schema', ok ? 'conforms' : errors, 'Deliverable conforms to the JSON Schema.', `Schema violations: ${errors.join('; ')}`)
      }
      case 'required_fields': {
        const c = cfg('required_fields')
        const missing = c.fields.filter((f) => !isPresent(getPath(json, f)))
        return outcome(missing.length === 0, rule, c.fields, { missing }, 'All required fields are present and non-empty.', `Missing or empty required fields: ${missing.join(', ')}.`)
      }
      case 'min_array_items': {
        const c = cfg('min_array_items')
        const r = getPath(json, c.path)
        const len = Array.isArray(r.value) ? r.value.length : null
        const ok = len !== null && len >= c.min
        return outcome(ok, rule, `${c.path} has at least ${c.min} items`, len === null ? 'not an array' : len, `${c.path} has ${len} items (minimum ${c.min}).`, len === null ? `${c.path} is missing or not an array.` : `${c.path} has ${len} items, minimum is ${c.min}.`)
      }
      case 'file_manifest': {
        const c = cfg('file_manifest')
        const r = getPath(json, c.path)
        if (!Array.isArray(r.value)) return fail(rule, `${c.path} is an array of {path, sha256}`, r.found ? 'not an array' : 'missing', `Manifest at ${c.path} is missing or not an array.`)
        const entries = r.value as Array<Record<string, unknown> | null>
        const invalid: string[] = []
        const mismatched: string[] = []
        const paths = new Set<string>()
        for (const [i, e] of entries.entries()) {
          if (!e || typeof e !== 'object' || typeof e.path !== 'string' || e.path === '') { invalid.push(`entry ${i}: path missing`); continue }
          const entryPath = e.path
          const entryHash = typeof e.sha256 === 'string' ? e.sha256 : null
          paths.add(entryPath)
          if (c.requireHashes && normalizeHash(entryHash) === null) invalid.push(`${entryPath}: sha256 missing or malformed`)
          if (ctx.files && entryPath in ctx.files && entryHash) {
            const actual = await sha256Hex(ctx.files[entryPath])
            if (actual !== normalizeHash(entryHash)) mismatched.push(entryPath)
          }
        }
        const missingFiles = c.requiredFiles.filter((f) => !paths.has(f))
        const ok = invalid.length === 0 && missingFiles.length === 0 && mismatched.length === 0
        const parts = [...invalid, ...missingFiles.map((f) => `required file ${f} not listed`), ...mismatched.map((f) => `${f}: content hash differs from manifest`)]
        return outcome(ok, rule, { requiredFiles: c.requiredFiles, requireHashes: c.requireHashes }, { entries: entries.length, invalid, missingFiles, mismatched }, `Manifest lists ${entries.length} well-formed entries.`, `Manifest problems: ${parts.join('; ')}.`)
      }
      case 'sha256_match': {
        const c = cfg('sha256_match')
        const actual = await sha256Hex(ctx.rawDeliverable)
        const expected = c.source === 'fixed' ? normalizeHash(c.expectedHash) : normalizeHash(ctx.declaredHash)
        if (expected === null) return fail(rule, c.source === 'fixed' ? 'a valid fixed hash' : 'a declared 64-hex SHA-256', ctx.declaredHash ?? 'none declared', c.source === 'fixed' ? 'The configured expected hash is not a valid SHA-256.' : 'No valid declared SHA-256 accompanied the submission.')
        return outcome(actual === expected, rule, expected, actual, 'Computed SHA-256 matches the expected hash.', 'Computed SHA-256 of the deliverable differs from the expected hash.')
      }
      case 'file_format': {
        const c = cfg('file_format')
        const problems: string[] = []
        if (c.rawFormat) {
          const f = checkFormat(ctx.rawDeliverable, c.rawFormat)
          if (!f.ok) problems.push(`raw ${c.rawFormat}: ${f.detail}`)
        }
        if (c.manifestPath && Array.isArray(c.allowedExtensions)) {
          const parsedJson = parseJson(ctx.rawDeliverable)
          const r = parsedJson.ok ? getPath(parsedJson.value, c.manifestPath) : { found: false, value: undefined }
          if (!Array.isArray(r.value)) problems.push(`manifest ${c.manifestPath} missing`)
          else {
            const allowed = c.allowedExtensions.map((e) => e.replace(/^\./, '').toLowerCase())
            for (const e of r.value as Array<Record<string, unknown> | null>) {
              const p = e && typeof e.path === 'string' ? e.path : ''
              if (!allowed.includes(extension(p))) problems.push(`${p || '(unnamed)'}: extension not allowed`)
            }
          }
        }
        return outcome(problems.length === 0, rule, { rawFormat: c.rawFormat ?? null, allowedExtensions: c.allowedExtensions ?? null }, problems.length === 0 ? 'ok' : problems, 'Format checks passed.', `Format problems: ${problems.join('; ')}.`)
      }
      case 'expected_value': {
        const c = cfg('expected_value')
        const r = getPath(json, c.path)
        const ok = r.found && compare(c.operator, r.value, c.value)
        return outcome(ok, rule, `${c.path} ${c.operator} ${canonicalize(c.value)}`, r.found ? r.value : 'missing', `${c.path} satisfies "${c.operator}".`, r.found ? `${c.path} does not satisfy "${c.operator}" ${canonicalize(c.value)}.` : `${c.path} is missing.`)
      }
      case 'deadline': {
        const c = cfg('deadline')
        const limit = c.mode === 'absolute' ? (c.deadline ?? 0) : ctx.jobExpiredAt - (c.secondsBeforeExpiry ?? 0)
        const ok = ctx.submittedAt <= limit
        return outcome(ok, rule, `submittedAt <= ${iso(limit)}`, iso(ctx.submittedAt), 'Submission arrived on or before the deadline.', `Submission at ${iso(ctx.submittedAt)} is after the deadline ${iso(limit)}.`)
      }
      case 'job_expiry': {
        const c = cfg('job_expiry')
        const latest = ctx.jobExpiredAt - c.minBufferSeconds
        const ok = ctx.submittedAt < ctx.jobExpiredAt && ctx.evaluatedAt < latest
        return outcome(ok, rule, `submission and evaluation before ${iso(latest)}`, { submittedAt: iso(ctx.submittedAt), evaluatedAt: iso(ctx.evaluatedAt) }, 'Submission and evaluation are inside the job expiry window.', ctx.submittedAt >= ctx.jobExpiredAt ? 'The submission was made after the job expired.' : 'The evaluation falls outside the job expiry window.')
      }
      case 'submission_metadata': {
        const c = cfg('submission_metadata')
        const md = ctx.metadata ?? {}
        const mime = typeof md.mimeType === 'string' ? md.mimeType : ''
        const problems: string[] = []
        for (const k of c.requiredKeys) if (!isPresent(getPath(md, k))) problems.push(`missing metadata key ${k}`)
        if (c.allowedMimeTypes && !c.allowedMimeTypes.includes(mime)) problems.push(`mimeType ${mime || 'none'} not allowed`)
        if (typeof c.maxSizeBytes === 'number' && !(typeof md.sizeBytes === 'number' && md.sizeBytes <= c.maxSizeBytes)) problems.push(`sizeBytes missing or above ${c.maxSizeBytes}`)
        return outcome(problems.length === 0, rule, { requiredKeys: c.requiredKeys, allowedMimeTypes: c.allowedMimeTypes ?? null, maxSizeBytes: c.maxSizeBytes ?? null }, problems.length === 0 ? md : problems, 'Submission metadata is complete.', `Metadata problems: ${problems.join('; ')}.`)
      }
    }
  } catch (e) {
    return { ...base(rule), expected: 'rule executes', actual: e instanceof Error ? e.message : 'unknown error', result: 'error', explanation: `Rule could not be executed: ${e instanceof Error ? e.message : 'unknown error'}` }
  }
}
