import type { RuleType } from '@/engine/types'

export interface RuleGroup {
  id: string
  label: string
  help: string
  types: RuleType[]
}

/** Display grouping only. A group is not stored in the configuration, so grouping never changes how an evaluator behaves or hashes. */
export const RULE_GROUPS: RuleGroup[] = [
  { id: 'structure', label: 'Structure', help: 'Shape of the deliverable', types: ['json_schema', 'required_fields', 'min_array_items', 'file_manifest', 'file_format'] },
  { id: 'integrity', label: 'Integrity', help: 'Hashes and commitments', types: ['sha256_match'] },
  { id: 'business', label: 'Business logic', help: 'Expected values', types: ['expected_value'] },
  { id: 'timing', label: 'Timing', help: 'Deadlines and job expiry', types: ['deadline', 'job_expiry'] },
  { id: 'metadata', label: 'Submission metadata', help: 'Information sent with the submission', types: ['submission_metadata'] },
]

export const groupOf = (t: RuleType): RuleGroup => RULE_GROUPS.find((g) => g.types.includes(t)) ?? RULE_GROUPS[0]
