import { describe, expect, it } from 'vitest'
import { getPath, parseJson, runRule, sha256Hex, type EvalContext, type RuleType } from '..'

const base: EvalContext = { rawDeliverable: '', submittedAt: 100, evaluatedAt: 200, jobExpiredAt: 1000 }
async function run(type: RuleType, config: Record<string, unknown>, raw: string, ctx: Partial<EvalContext> = {}) {
  const c = { ...base, rawDeliverable: raw, ...ctx }
  return runRule({ id: 't', type, version: 1, label: 't', config }, c, parseJson(raw))
}
const res = async (...a: Parameters<typeof run>) => (await run(...a)).result

describe('rule: json_schema', () => {
  const schema = { type: 'object', required: ['title'], properties: { title: { type: 'string', minLength: 1 } } }
  it('passes a conforming document and fails a violating one with the violation listed', async () => {
    expect(await res('json_schema', { schema }, '{"title":"x"}')).toBe('pass')
    const bad = await run('json_schema', { schema }, '{"title":""}')
    expect(bad.result).toBe('fail')
    expect(bad.explanation).toContain('/title')
  })
  it('fails (not throws) on malformed JSON', async () => expect(await res('json_schema', { schema }, '{')).toBe('fail'))
  it('reports an error result for an uncompilable schema', async () => expect(await res('json_schema', { schema: { type: 'nonsense' } }, '{}')).toBe('error'))
})

describe('rule: required_fields', () => {
  it('requires presence and non-empty values, including nested and indexed paths', async () => {
    const cfg = { fields: ['a.b', 'list[1].k'] }
    expect(await res('required_fields', cfg, '{"a":{"b":1},"list":[{},{"k":true}]}')).toBe('pass')
    expect(await res('required_fields', cfg, '{"a":{"b":""},"list":[{},{"k":true}]}')).toBe('fail')
    expect(await res('required_fields', cfg, '{"a":{"b":1},"list":[{}]}')).toBe('fail')
    expect(await res('required_fields', { fields: ['x'] }, '{"x":[]}')).toBe('fail')
    expect(await res('required_fields', { fields: ['x'] }, '{"x":null}')).toBe('fail')
    expect(await res('required_fields', { fields: ['x'] }, '{"x":0}')).toBe('pass')
  })
})

describe('rule: min_array_items', () => {
  it('compares array length with the minimum', async () => {
    expect(await res('min_array_items', { path: 's', min: 3 }, '{"s":[1,2,3]}')).toBe('pass')
    expect(await res('min_array_items', { path: 's', min: 3 }, '{"s":[1,2]}')).toBe('fail')
    expect(await res('min_array_items', { path: 's', min: 1 }, '{"s":"abc"}')).toBe('fail')
    expect(await res('min_array_items', { path: 'missing', min: 0 }, '{}')).toBe('fail')
  })
})

describe('rule: file_manifest', () => {
  const h = 'a'.repeat(64)
  const cfg = { path: 'files', requiredFiles: ['README.md'], requireHashes: true }
  it('accepts a complete manifest', async () => expect(await res('file_manifest', cfg, JSON.stringify({ files: [{ path: 'README.md', sha256: h }] }))).toBe('pass'))
  it('rejects a missing required file, a malformed hash and a non-array manifest', async () => {
    expect(await res('file_manifest', cfg, JSON.stringify({ files: [{ path: 'a.txt', sha256: h }] }))).toBe('fail')
    expect(await res('file_manifest', cfg, JSON.stringify({ files: [{ path: 'README.md', sha256: 'zz' }] }))).toBe('fail')
    expect(await res('file_manifest', cfg, '{"files":{}}')).toBe('fail')
    expect(await res('file_manifest', cfg, '{"files":[null]}')).toBe('fail')
  })
  it('compares supplied file contents with the manifest hashes', async () => {
    const manifest = JSON.stringify({ files: [{ path: 'README.md', sha256: await sha256Hex('hello') }] })
    expect(await res('file_manifest', cfg, manifest, { files: { 'README.md': 'hello' } })).toBe('pass')
    expect(await res('file_manifest', cfg, manifest, { files: { 'README.md': 'HELLO' } })).toBe('fail')
  })
})

describe('rule: sha256_match', () => {
  it('matches declared and fixed hashes, with or without 0x', async () => {
    const raw = '{"a":1}'
    const h = await sha256Hex(raw)
    expect(await res('sha256_match', { source: 'declared' }, raw, { declaredHash: h })).toBe('pass')
    expect(await res('sha256_match', { source: 'declared' }, raw, { declaredHash: '0x' + h.toUpperCase() })).toBe('pass')
    expect(await res('sha256_match', { source: 'declared' }, raw, { declaredHash: 'b'.repeat(64) })).toBe('fail')
    expect(await res('sha256_match', { source: 'declared' }, raw, {})).toBe('fail')
    expect(await res('sha256_match', { source: 'declared' }, raw, { declaredHash: 'not-hex' })).toBe('fail')
    expect(await res('sha256_match', { source: 'fixed', expectedHash: h }, raw)).toBe('pass')
    expect(await res('sha256_match', { source: 'fixed', expectedHash: 'c'.repeat(64) }, raw)).toBe('fail')
  })
  it('is sensitive to a single changed byte', async () => {
    const h = await sha256Hex('{"a":1}')
    expect(await res('sha256_match', { source: 'declared' }, '{"a":2}', { declaredHash: h })).toBe('fail')
  })
})

describe('rule: file_format', () => {
  it('checks raw formats', async () => {
    expect(await res('file_format', { rawFormat: 'json' }, '{"a":1}')).toBe('pass')
    expect(await res('file_format', { rawFormat: 'json' }, '{a:1}')).toBe('fail')
    expect(await res('file_format', { rawFormat: 'csv' }, 'a,b\n1,2')).toBe('pass')
    expect(await res('file_format', { rawFormat: 'csv' }, 'a,b\n1,2,3')).toBe('fail')
    expect(await res('file_format', { rawFormat: 'markdown' }, '# Title\ntext')).toBe('pass')
    expect(await res('file_format', { rawFormat: 'markdown' }, 'no heading')).toBe('fail')
    expect(await res('file_format', { rawFormat: 'text' }, '   ')).toBe('fail')
  })
  it('enforces the extension allow-list on a manifest', async () => {
    const cfg = { manifestPath: 'files', allowedExtensions: ['md', '.json'] }
    expect(await res('file_format', cfg, '{"files":[{"path":"a.md"},{"path":"b.JSON"}]}')).toBe('pass')
    expect(await res('file_format', cfg, '{"files":[{"path":"run.exe"}]}')).toBe('fail')
    expect(await res('file_format', cfg, '{"files":[{"path":"noextension"}]}')).toBe('fail')
  })
})

describe('rule: expected_value', () => {
  const cases: Array<[string, unknown, string, boolean]> = [
    ['equals', 'ok', '{"v":"ok"}', true], ['equals', 'ok', '{"v":"no"}', false], ['not_equals', 'TODO', '{"v":"TODO"}', false],
    ['contains', 'ab', '{"v":"xaby"}', true], ['contains', 2, '{"v":[1,2]}', true], ['contains', 9, '{"v":[1,2]}', false],
    ['starts_with', 'ht', '{"v":"https"}', true], ['gte', 3, '{"v":3}', true], ['gte', 3, '{"v":2}', false], ['gte', 3, '{"v":"9"}', false],
    ['lte', 3, '{"v":3}', true], ['lte', 3, '{"v":4}', false], ['one_of', ['a', 'b'], '{"v":"b"}', true], ['one_of', ['a', 'b'], '{"v":"c"}', false],
  ]
  for (const [op, value, raw, expected] of cases) {
    it(`${op} ${JSON.stringify(value)} on ${raw} is ${expected ? 'pass' : 'fail'}`, async () => {
      expect(await res('expected_value', { path: 'v', operator: op, value }, raw)).toBe(expected ? 'pass' : 'fail')
    })
  }
  it('fails when the field is missing', async () => expect(await res('expected_value', { path: 'v', operator: 'equals', value: 1 }, '{}')).toBe('fail'))
})

describe('rule: deadline, job_expiry, submission_metadata', () => {
  it('deadline absolute: inclusive boundary', async () => {
    expect(await res('deadline', { mode: 'absolute', deadline: 100 }, '{}')).toBe('pass')
    expect(await res('deadline', { mode: 'absolute', deadline: 99 }, '{}')).toBe('fail')
  })
  it('deadline relative to expiry', async () => {
    expect(await res('deadline', { mode: 'before_expiry', secondsBeforeExpiry: 900 }, '{}')).toBe('pass')
    expect(await res('deadline', { mode: 'before_expiry', secondsBeforeExpiry: 901 }, '{}')).toBe('fail')
  })
  it('job_expiry: submission and evaluation must precede expiry minus the buffer', async () => {
    expect(await res('job_expiry', { minBufferSeconds: 0 }, '{}')).toBe('pass')
    expect(await res('job_expiry', { minBufferSeconds: 801 }, '{}')).toBe('fail')
    expect(await res('job_expiry', { minBufferSeconds: 0 }, '{}', { submittedAt: 1000 })).toBe('fail')
    expect(await res('job_expiry', { minBufferSeconds: 0 }, '{}', { evaluatedAt: 1000 })).toBe('fail')
  })
  it('submission_metadata: keys, MIME types and size', async () => {
    const cfg = { requiredKeys: ['submitter'], allowedMimeTypes: ['text/markdown'], maxSizeBytes: 10 }
    expect(await res('submission_metadata', cfg, '{}', { metadata: { submitter: '0x1', mimeType: 'text/markdown', sizeBytes: 10 } })).toBe('pass')
    expect(await res('submission_metadata', cfg, '{}', { metadata: { mimeType: 'text/markdown', sizeBytes: 10 } })).toBe('fail')
    expect(await res('submission_metadata', cfg, '{}', { metadata: { submitter: '0x1', mimeType: 'image/png', sizeBytes: 10 } })).toBe('fail')
    expect(await res('submission_metadata', cfg, '{}', { metadata: { submitter: '0x1', mimeType: 'text/markdown', sizeBytes: 11 } })).toBe('fail')
    expect(await res('submission_metadata', cfg, '{}', {})).toBe('fail')
  })
})

describe('rule results carry the required audit fields', () => {
  it('has id, type, version, expected, actual, result and explanation', async () => {
    const r = await run('required_fields', { fields: ['a'] }, '{}')
    expect(r).toMatchObject({ ruleId: 't', type: 'required_fields', version: 1, result: 'fail' })
    expect(r.expected).toBeDefined()
    expect(r.actual).toBeDefined()
    expect(r.explanation.length).toBeGreaterThan(5)
  })
  it('getPath never reads inherited properties', () => {
    expect(getPath({}, '__proto__').found).toBe(false)
    expect(getPath({}, 'constructor').found).toBe(false)
    expect(getPath({ a: [1] }, 'a[0]').value).toBe(1)
  })
})
