import type { Address, JobSnapshot, JobState, SimExpected, SimInput, TestCase } from './types'

/**
 * Built-in simulation scenarios for the sample "API Research Report" job.
 * Every address, timestamp and URL below is SAMPLE data: nothing here was read from a blockchain.
 */
export const SAMPLE_BASE_TIME = 1_800_000_000
export const SAMPLE_ADDRESSES = {
  client: '0x1111111111111111111111111111111111111111' as Address,
  provider: '0x2222222222222222222222222222222222222222' as Address,
  evaluator: '0x3333333333333333333333333333333333333333' as Address,
  stranger: '0x4444444444444444444444444444444444444444' as Address,
}

const HOUR = 3600
export const SAMPLE_EXPIRY = SAMPLE_BASE_TIME + 48 * HOUR

export function sampleJob(state: JobState): JobSnapshot {
  return {
    id: 'sample-1',
    ...{ client: SAMPLE_ADDRESSES.client, provider: SAMPLE_ADDRESSES.provider, evaluator: SAMPLE_ADDRESSES.evaluator },
    state,
    budget: '5000000',
    createdAt: SAMPLE_BASE_TIME,
    expiredAt: SAMPLE_EXPIRY,
    hook: '0x0000000000000000000000000000000000000000',
  }
}

export const VALID_REPORT = JSON.stringify(
  {
    title: 'Arc developer tooling landscape',
    summary: 'A short comparison of public documentation and standards relevant to building on Arc.',
    sources: [
      { title: 'Arc documentation', url: 'https://docs.arc.io/' },
      { title: 'ERC-8183: Agentic Commerce', url: 'https://eips.ethereum.org/EIPS/eip-8183' },
      { title: 'Circle developer documentation', url: 'https://developers.circle.com/' },
    ],
  },
  null,
  2,
)

const base = (over: Partial<SimInput> = {}): SimInput => ({
  job: sampleJob('Submitted'),
  rawDeliverable: VALID_REPORT,
  declaredHash: 'auto',
  submittedAt: SAMPLE_BASE_TIME + 1 * HOUR,
  evaluatedAt: SAMPLE_BASE_TIME + 2 * HOUR,
  caller: 'evaluator',
  priorEvaluations: 0,
  flow: 'evaluate',
  ...over,
})

function tc(id: string, name: string, description: string, input: SimInput, expected: SimExpected): TestCase {
  return { id, name, description, builtin: true, tags: ['sample', 'api-research-report'], input, expected }
}

const SOURCES = (JSON.parse(VALID_REPORT) as { sources: unknown[] }).sources
const withoutSummary = JSON.stringify({ title: 'Report', sources: SOURCES })
const withoutSources = JSON.stringify({ title: 'Report', summary: 'Has a summary but no sources.' })
const placeholder = JSON.stringify({ title: 'TODO', summary: '', sources: [] })

/** Scenario expectations assume the "API Research Report" template (rule IDs r_json, r_fields, ...). */
export const BUILTIN_SCENARIOS: TestCase[] = [
  tc('s01', '01 Valid submission', 'A complete report, correct hash, on time. Evaluator completes the job.', base(), { outcome: 'complete', finalState: 'Completed', failedRules: [] }),
  tc('s02', '02 Missing required field', 'The summary field is absent.', base({ rawDeliverable: withoutSummary }), { outcome: 'reject', finalState: 'Rejected', failedRules: ['r_fields'] }),
  tc('s03', '03 Missing sources', 'No sources array at all, so both the required field and the minimum count fail.', base({ rawDeliverable: withoutSources }), { outcome: 'reject', finalState: 'Rejected', failedRules: ['r_fields', 'r_sources'] }),
  tc('s04', '04 Malformed JSON', 'The deliverable is truncated JSON.', base({ rawDeliverable: '{"title": "Report", "summary": ' }), { outcome: 'reject', finalState: 'Rejected', failedRules: ['r_json', 'r_fields', 'r_sources', 'r_placeholder'] }),
  tc('s05', '05 Incorrect SHA-256 hash', 'The provider declared a hash that does not match the deliverable bytes.', base({ declaredHash: 'a'.repeat(64) }), { outcome: 'reject', finalState: 'Rejected', failedRules: ['r_hash'] }),
  tc('s06', '06 Late submission', 'Submitted 25h after creation; the template requires 24h before the 48h expiry, so the deadline is at 24h.', base({ submittedAt: SAMPLE_BASE_TIME + 25 * HOUR, evaluatedAt: SAMPLE_BASE_TIME + 26 * HOUR }), { outcome: 'reject', finalState: 'Rejected', failedRules: ['r_deadline'] }),
  tc('s07', '07 Expired job', 'The evaluator tries to complete after the job expired. The model only allows claimRefund then.', base({ evaluatedAt: SAMPLE_EXPIRY + 60 }), { outcome: 'revert', finalState: 'Submitted', errorCode: 'expired' }),
  tc('s08', '08 Duplicate evaluation', 'The job was already completed; a second evaluation must not apply.', base({ job: sampleJob('Completed'), priorEvaluations: 1 }), { outcome: 'revert', finalState: 'Completed', errorCode: 'invalid_state' }),
  tc('s09', '09 Unauthorized evaluator', 'An address that is not the job evaluator tries to evaluate.', base({ caller: 'stranger' }), { outcome: 'revert', finalState: 'Submitted', errorCode: 'unauthorized' }),
  tc('s10', '10 Invalid job state', 'The job is only Funded; nothing has been submitted yet.', base({ job: sampleJob('Funded') }), { outcome: 'revert', finalState: 'Funded', errorCode: 'invalid_state' }),
  tc('s11', '11 Rejected deliverable', 'A placeholder deliverable fails several checks and the evaluator rejects it.', base({ rawDeliverable: placeholder }), { outcome: 'reject', finalState: 'Rejected', failedRules: ['r_fields', 'r_sources', 'r_placeholder'] }),
  tc('s12', '12 Expiry and refund workflow', 'The provider never submitted. After expiry anyone can claim the refund.', base({ job: sampleJob('Funded'), flow: 'expire', caller: 'stranger', evaluatedAt: SAMPLE_EXPIRY + 60 }), { outcome: 'refund', finalState: 'Expired' }),
]
