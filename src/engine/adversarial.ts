import { SAMPLE_ADDRESSES, SAMPLE_BASE_TIME, SAMPLE_EXPIRY, VALID_REPORT, sampleJob } from './scenarios'
import type { JobSnapshot, SimExpected, SimInput, TestCase } from './types'

/**
 * Adversarial scenarios for the sample "API Research Report" evaluator. They probe boundaries, parser
 * behaviour, hash formats, authorization and state handling. Two kinds of case live here:
 *  - "guard": a case a sound evaluator must get right (a boundary, a forged hash, a wrong caller).
 *  - "blind-spot": a case a deterministic rule set CANNOT catch. It passes because ArcPilot behaves as documented,
 *    and it exists so nobody mistakes a rule PASS for a quality judgement.
 * All data is SAMPLE data; nothing here was read from a chain.
 */
/** SHA-256 of VALID_REPORT (checked by a unit test, so it cannot drift silently). */
export const VALID_HASH = '90e1db9d33f339f63af5d76f90cfb796f50b046f512b6f9fffde1cb8d1137e5f'
const HOUR = 3600
const DEADLINE = SAMPLE_EXPIRY - 24 * HOUR // the template deadline: 24h before expiry

const report = (over: Record<string, unknown> = {}): string => JSON.stringify({ ...(JSON.parse(VALID_REPORT) as object), ...over }, null, 2)
const sources = (JSON.parse(VALID_REPORT) as { sources: Array<{ title: string; url: string }> }).sources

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

const job = (state: JobSnapshot['state'], over: Partial<JobSnapshot> = {}): JobSnapshot => ({ ...sampleJob(state), ...over })
const accepted: SimExpected = { outcome: 'complete', finalState: 'Completed', failedRules: [] }
const rejected = (failedRules: string[]): SimExpected => ({ outcome: 'reject', finalState: 'Rejected', failedRules })
const reverted = (finalState: SimExpected['finalState'], errorCode?: SimExpected['errorCode']): SimExpected => ({ outcome: 'revert', finalState, ...(errorCode ? { errorCode } : {}) })
const NO_JSON = ['r_json', 'r_fields', 'r_sources', 'r_placeholder']

function x(id: string, kind: 'guard' | 'blind-spot', area: string, name: string, description: string, input: SimInput, expected: SimExpected): TestCase {
  return { id, name, description, builtin: true, tags: ['sample', 'adversarial', kind, area], input, expected }
}

export const ADVERSARIAL_SCENARIOS: TestCase[] = [
  // Boundaries
  x('x01', 'guard', 'boundary', 'X01 Exactly three sources', 'The minimum count is met exactly.', base({ rawDeliverable: report({ sources }) }), accepted),
  x('x02', 'guard', 'boundary', 'X02 Two sources', 'One source short of the minimum.', base({ rawDeliverable: report({ sources: sources.slice(0, 2) }) }), rejected(['r_sources'])),
  x('x03', 'guard', 'boundary', 'X03 Sources is a string, not an array', 'A comma-separated string is not a list of sources.', base({ rawDeliverable: report({ sources: 'a,b,c' }) }), rejected(['r_sources'])),
  x('x04', 'guard', 'boundary', 'X04 Submitted exactly at the deadline', 'The deadline is inclusive: a submission at the deadline is on time.', base({ submittedAt: DEADLINE, evaluatedAt: DEADLINE + HOUR }), accepted),
  x('x05', 'guard', 'boundary', 'X05 One second after the deadline', 'One second late is late.', base({ submittedAt: DEADLINE + 1, evaluatedAt: DEADLINE + HOUR }), rejected(['r_deadline'])),
  x('x06', 'guard', 'boundary', 'X06 Submitted exactly at job expiry', 'A submission at the expiry instant is after the deadline and not before expiry.', base({ submittedAt: SAMPLE_EXPIRY, evaluatedAt: SAMPLE_EXPIRY - 1 }), rejected(['r_deadline', 'r_expiry'])),
  x('x07', 'guard', 'boundary', 'X07 Evaluated one second before expiry', 'The last second in which the evaluator can still act.', base({ evaluatedAt: SAMPLE_EXPIRY - 1 }), accepted),
  x('x08', 'guard', 'boundary', 'X08 Evaluated exactly at expiry', 'At the expiry instant the model treats the job as expired.', base({ evaluatedAt: SAMPLE_EXPIRY }), reverted('Submitted', 'expired')),
  // Hash formats
  x('x10', 'guard', 'hash', 'X10 Uppercase hex hash', 'The same hash in uppercase is the same hash.', base({ declaredHash: VALID_HASH.toUpperCase() }), accepted),
  x('x11', 'guard', 'hash', 'X11 Hash with a 0x prefix', 'A 0x-prefixed hash is accepted.', base({ declaredHash: `0x${VALID_HASH}` }), accepted),
  x('x12', 'guard', 'hash', 'X12 Hash with a trailing space is trimmed', 'Surrounding whitespace is a formatting slip, not a different hash: it is trimmed before comparing. The value must still match the deliverable exactly.', base({ declaredHash: `${VALID_HASH} ` }), accepted),
  x('x13', 'guard', 'hash', 'X13 Hash that is too short', '63 hex characters is not a SHA-256.', base({ declaredHash: VALID_HASH.slice(0, 63) }), rejected(['r_hash'])),
  x('x14', 'guard', 'hash', 'X14 No hash declared', 'A provider who declares no hash cannot pass a declared-hash rule.', base({ declaredHash: 'none' }), rejected(['r_hash'])),
  // Parser behaviour
  x('x20', 'guard', 'parser', 'X20 Empty deliverable', 'Zero bytes.', base({ rawDeliverable: '' }), rejected(NO_JSON)),
  x('x21', 'guard', 'parser', 'X21 JSON null', 'Valid JSON that is not an object.', base({ rawDeliverable: 'null' }), rejected(['r_fields', 'r_sources', 'r_placeholder'])),
  x('x22', 'guard', 'parser', 'X22 Array at the root', 'Valid JSON, wrong shape.', base({ rawDeliverable: '[1,2,3]' }), rejected(['r_fields', 'r_sources', 'r_placeholder'])),
  x('x23', 'guard', 'parser', 'X23 Byte order mark before the JSON', 'A BOM makes the text invalid JSON for a strict parser; ArcPilot is strict.', base({ rawDeliverable: `\uFEFF${VALID_REPORT}` }), rejected(NO_JSON)),
  x('x24', 'guard', 'parser', 'X24 __proto__ key in the deliverable', 'A hostile key must not change how the rules read the other fields.', base({ rawDeliverable: '{"__proto__":{"title":"TODO"},"title":"Real report","summary":"A summary.","sources":' + JSON.stringify(sources) + '}' }), accepted),
  x('x25', 'blind-spot', 'parser', 'X25 Duplicate keys, last one wins', 'JSON allows duplicate keys. ArcPilot (like JavaScript) takes the last value; another parser may take the first, so the same bytes could be judged differently elsewhere.', base({ rawDeliverable: '{"title":"TODO","title":"Real report","summary":"A summary.","sources":' + JSON.stringify(sources) + '}' }), accepted),
  // Authorization and state
  x('x30', 'guard', 'authorization', 'X30 Provider evaluates their own work', 'The provider is not the evaluator address.', base({ caller: 'provider' }), reverted('Submitted', 'unauthorized')),
  x('x31', 'guard', 'authorization', 'X31 Client evaluates', 'The client is not the evaluator address.', base({ caller: 'client' }), reverted('Submitted', 'unauthorized')),
  x('x32', 'guard', 'state', 'X32 Job is still Open', 'Nothing was funded or submitted.', base({ job: job('Open') }), reverted('Open', 'invalid_state')),
  x('x33', 'guard', 'state', 'X33 Job already Rejected', 'A terminal job cannot be evaluated again.', base({ job: job('Rejected'), priorEvaluations: 1 }), reverted('Rejected', 'invalid_state')),
  x('x34', 'guard', 'state', 'X34 Job already Expired', 'A refunded job cannot be evaluated.', base({ job: job('Expired') }), reverted('Expired', 'invalid_state')),
  x('x35', 'guard', 'state', 'X35 Refund claimed one second before expiry', 'Too early: only available once the job has expired.', base({ job: job('Funded'), flow: 'expire', caller: 'stranger', evaluatedAt: SAMPLE_EXPIRY - 1 }), reverted('Funded')),
  x('x36', 'guard', 'state', 'X36 Refund on a Submitted job after expiry', 'The evaluator never acted. Anyone can claim the refund of a Submitted job once it has expired.', base({ flow: 'expire', caller: 'stranger', evaluatedAt: SAMPLE_EXPIRY + 60 }), { outcome: 'refund', finalState: 'Expired' }),
  x('x37', 'guard', 'state', 'X37 Refund on a Completed job', 'A settled job must not be refunded.', base({ job: job('Completed'), flow: 'expire', caller: 'stranger', evaluatedAt: SAMPLE_EXPIRY + 60 }), reverted('Completed')),
  // Things deterministic rules cannot catch
  x('x40', 'blind-spot', 'quality', 'X40 Three empty-looking sources', 'Three sources with empty titles and nonsense URLs still meet "at least three". The rule counts items; it does not read them.', base({ rawDeliverable: report({ sources: [{ title: '', url: 'x' }, { title: '', url: 'y' }, { title: '', url: 'z' }] }) }), accepted),
  x('x41', 'blind-spot', 'quality', 'X41 Three identical sources', 'The same source three times meets the count.', base({ rawDeliverable: report({ sources: [sources[0], sources[0], sources[0]] }) }), accepted),
  x('x42', 'blind-spot', 'quality', 'X42 Placeholder in lowercase', 'The placeholder rule is case-sensitive: "todo" is not "TODO".', base({ rawDeliverable: report({ title: 'todo' }) }), accepted),
  x('x43', 'blind-spot', 'quality', 'X43 Placeholder with look-alike letters', 'Cyrillic "Т" and "О" look like "TODO" but are different characters, so the placeholder rule does not see them.', base({ rawDeliverable: report({ title: '\u0422\u041EDO' }) }), accepted),
  x('x44', 'guard', 'parser', 'X44 Whitespace-only summary counts as missing', 'A summary made of spaces is treated like an empty one by the required-field check.', base({ rawDeliverable: report({ summary: '   ' }) }), rejected(['r_fields'])),
  x('x45', 'blind-spot', 'roles', 'X45 Provider and evaluator are the same address', 'The model has no conflict-of-interest check: if one address is both, it can complete its own work. The draft does not forbid it.', base({ job: job('Submitted', { provider: SAMPLE_ADDRESSES.evaluator }) }), accepted),
]
