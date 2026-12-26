import type { EvaluatorConfig, Rule, RuleType } from './types'

export interface EvaluatorTemplate {
  id: string
  name: string
  description: string
  build: (now?: string) => EvaluatorConfig
}

let counter = 0
const rule = (id: string, type: RuleType, label: string, config: Record<string, unknown>): Rule => ({ id, type, version: 1, label, config })

function make(templateId: string, name: string, description: string, rules: Rule[], now: string): EvaluatorConfig {
  counter += 1
  return { id: `${templateId}-${Date.now().toString(36)}${counter}`, name, description, version: 1, createdAt: now, updatedAt: now, templateId, rules }
}

const DAY = 86400

export const TEMPLATES: EvaluatorTemplate[] = [
  {
    id: 'api-research-report',
    name: 'API Research Report',
    description: 'Valid JSON report with title, summary and at least three sources, a matching hash, and a timely submission.',
    build: (now = new Date().toISOString()) =>
      make('api-research-report', 'API Research Report', 'Valid JSON report with title, summary and at least three sources.', [
        rule('r_json', 'file_format', 'Deliverable is valid JSON', { rawFormat: 'json' }),
        rule('r_fields', 'required_fields', 'Required fields: title, summary, sources', { fields: ['title', 'summary', 'sources'] }),
        rule('r_sources', 'min_array_items', 'At least three sources', { path: 'sources', min: 3 }),
        rule('r_placeholder', 'expected_value', 'Title is not a placeholder', { path: 'title', operator: 'not_equals', value: 'TODO' }),
        rule('r_hash', 'sha256_match', 'Declared SHA-256 matches deliverable', { source: 'declared' }),
        rule('r_deadline', 'deadline', 'Submitted at least 24h before job expiry', { mode: 'before_expiry', secondsBeforeExpiry: DAY }),
        rule('r_expiry', 'job_expiry', 'Evaluated before job expiry', { minBufferSeconds: 0 }),
      ], now),
  },
  {
    id: 'structured-json',
    name: 'Structured JSON Deliverable',
    description: 'Validates a deliverable against a JSON Schema and checks a declared hash.',
    build: (now = new Date().toISOString()) =>
      make('structured-json', 'Structured JSON Deliverable', 'Schema-validated JSON output.', [
        rule('r_schema', 'json_schema', 'Conforms to deliverable schema', {
          schema: {
            type: 'object',
            required: ['id', 'kind', 'data'],
            properties: { id: { type: 'string', minLength: 1 }, kind: { type: 'string', enum: ['report', 'dataset', 'summary'] }, data: { type: 'object' } },
            additionalProperties: true,
          },
        }),
        rule('r_fields', 'required_fields', 'Required fields: id, kind, data', { fields: ['id', 'kind', 'data'] }),
        rule('r_hash', 'sha256_match', 'Declared SHA-256 matches deliverable', { source: 'declared' }),
        rule('r_deadline', 'deadline', 'Submitted before the deadline', { mode: 'before_expiry', secondsBeforeExpiry: DAY }),
      ], now),
  },
  {
    id: 'file-submission',
    name: 'File Submission Verification',
    description: 'A JSON manifest of files with SHA-256 hashes, allowed extensions, and submission metadata.',
    build: (now = new Date().toISOString()) =>
      make('file-submission', 'File Submission Verification', 'Manifest-based file submission checks.', [
        rule('r_manifest', 'file_manifest', 'Manifest lists required files with hashes', { path: 'files', requiredFiles: ['README.md'], requireHashes: true }),
        rule('r_ext', 'file_format', 'Only allowed file extensions', { manifestPath: 'files', allowedExtensions: ['md', 'json', 'csv', 'txt', 'pdf'] }),
        rule('r_hash', 'sha256_match', 'Declared SHA-256 matches manifest document', { source: 'declared' }),
        rule('r_meta', 'submission_metadata', 'Metadata has submitter and a size limit', { requiredKeys: ['submitter'], maxSizeBytes: 5_000_000 }),
        rule('r_expiry', 'job_expiry', 'Evaluated before job expiry', { minBufferSeconds: 0 }),
      ], now),
  },
  {
    id: 'data-processing',
    name: 'Data Processing Task',
    description: 'Checks processing output counts and a stated status.',
    build: (now = new Date().toISOString()) =>
      make('data-processing', 'Data Processing Task', 'Row counts and output checks for data jobs.', [
        rule('r_json', 'file_format', 'Deliverable is valid JSON', { rawFormat: 'json' }),
        rule('r_rows', 'expected_value', 'rowCount is at least 1', { path: 'rowCount', operator: 'gte', value: 1 }),
        rule('r_status', 'expected_value', 'status is "ok"', { path: 'status', operator: 'equals', value: 'ok' }),
        rule('r_outputs', 'min_array_items', 'At least one output file', { path: 'outputs', min: 1 }),
        rule('r_hash', 'sha256_match', 'Declared SHA-256 matches deliverable', { source: 'declared' }),
        rule('r_deadline', 'deadline', 'Submitted before the deadline', { mode: 'before_expiry', secondsBeforeExpiry: DAY }),
      ], now),
  },
  {
    id: 'document-validation',
    name: 'Document Validation',
    description: 'A markdown document with accepted MIME type metadata and a matching hash.',
    build: (now = new Date().toISOString()) =>
      make('document-validation', 'Document Validation', 'Document format and metadata checks.', [
        rule('r_md', 'file_format', 'Deliverable is markdown with a heading', { rawFormat: 'markdown' }),
        rule('r_meta', 'submission_metadata', 'Accepted MIME type and size', { requiredKeys: ['submitter', 'mimeType'], allowedMimeTypes: ['text/markdown'], maxSizeBytes: 200_000 }),
        rule('r_hash', 'sha256_match', 'Declared SHA-256 matches document', { source: 'declared' }),
        rule('r_deadline', 'deadline', 'Submitted before the deadline', { mode: 'before_expiry', secondsBeforeExpiry: DAY }),
        rule('r_expiry', 'job_expiry', 'Evaluated before job expiry', { minBufferSeconds: 0 }),
      ], now),
  },
]

export function getTemplate(id: string): EvaluatorTemplate | undefined {
  return TEMPLATES.find((t) => t.id === id)
}

/** A blank evaluator with a single starter rule. */
export function blankConfig(now = new Date().toISOString()): EvaluatorConfig {
  return make('custom', 'Untitled evaluator', '', [rule('r1', 'required_fields', 'Required fields', { fields: ['title'] })], now)
}

/** Default configuration shape for each rule type, used by "Add rule" in the Studio. */
export const RULE_DEFAULTS: Record<RuleType, { label: string; help: string; config: Record<string, unknown> }> = {
  json_schema: { label: 'JSON Schema validation', help: 'Validate the parsed deliverable against a self-contained JSON Schema (draft-07 keywords).', config: { schema: { type: 'object', required: ['title'] } } },
  required_fields: { label: 'Required fields', help: 'Each listed path must exist and be non-empty. Use dots or [n] for nesting.', config: { fields: ['title'] } },
  min_array_items: { label: 'Minimum array items', help: 'The array at the path must contain at least N items.', config: { path: 'items', min: 1 } },
  file_manifest: { label: 'File manifest', help: 'A manifest array of {path, sha256}. Optionally require named files.', config: { path: 'files', requiredFiles: [], requireHashes: true } },
  sha256_match: { label: 'SHA-256 comparison', help: 'Compare the computed SHA-256 of the raw deliverable with the declared or a fixed hash.', config: { source: 'declared' } },
  file_format: { label: 'File format', help: 'Raw format check (json, csv, markdown, text) and manifest extension allow-list.', config: { rawFormat: 'json' } },
  expected_value: { label: 'Expected value', help: 'Compare a field with an expected value (equals, contains, gte, ...).', config: { path: 'status', operator: 'equals', value: 'ok' } },
  deadline: { label: 'Deadline', help: 'The submission time must not be later than the deadline.', config: { mode: 'before_expiry', secondsBeforeExpiry: DAY } },
  job_expiry: { label: 'Job expiry', help: 'Submission and evaluation must fall before the job expiry (minus an optional buffer).', config: { minBufferSeconds: 0 } },
  submission_metadata: { label: 'Submission metadata', help: 'Required metadata keys, allowed MIME types and a size limit.', config: { requiredKeys: ['submitter'] } },
}
