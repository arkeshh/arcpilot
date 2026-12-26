import { afterEach, describe, expect, it, vi } from 'vitest'
import { withRetry, fetchJob, probeAction } from '@/chain/erc8183'
import {
  MAX_DELIVERABLE_BYTES,
  SAMPLE_BASE_TIME,
  SAMPLE_EXPIRY,
  buildEvidence,
  computeIntegrityHash,
  evaluate,
  getTemplate,
  sha256Hex,
  validateEvaluatorConfig,
  verifyEvidence,
  findDisallowedSchemaKeywords,
  type EvaluatorConfig,
} from '..'
import { safeJson, MAX_IMPORT_CHARS } from '@/ui/primitives'

const cfg = (): EvaluatorConfig => getTemplate('api-research-report')!.build('2026-01-01T00:00:00.000Z')
const ctx = (raw: string) => ({ rawDeliverable: raw, declaredHash: undefined, submittedAt: SAMPLE_BASE_TIME + 10, evaluatedAt: SAMPLE_BASE_TIME + 20, jobExpiredAt: SAMPLE_EXPIRY })
afterEach(() => vi.restoreAllMocks())

describe('arbitrary code execution and injection', () => {
  it('rejects unknown and prototype-named rule types', () => {
    for (const type of ['run_script', 'constructor', '__proto__', 'toString', 'eval']) {
      const c = cfg()
      c.rules = [{ id: 'x', type: type as never, version: 1, label: 'x', config: {} }]
      expect(validateEvaluatorConfig(c).ok, type).toBe(false)
    }
  })
  it('rejects an unknown operator', () => {
    const c = cfg()
    c.rules = [{ id: 'x', type: 'expected_value', version: 1, label: 'x', config: { path: 'a', operator: 'eval', value: 'process.exit()' } }]
    expect(validateEvaluatorConfig(c).ok).toBe(false)
  })
  it('does not pollute Object.prototype when the deliverable has a __proto__ key', async () => {
    await evaluate(cfg(), ctx('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"title":"x","summary":"y","sources":[1,2,3]}'))
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
  it('never fetches a remote schema, even nested', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const c = cfg()
    c.rules = [{ id: 's', type: 'json_schema', version: 1, label: 's', config: { schema: { type: 'object', properties: { a: { $ref: 'https://example.com/evil.json' } } } } }]
    expect(validateEvaluatorConfig(c).ok).toBe(false)
    const r = await evaluate({ ...c }, ctx('{"a":1}'))
    expect(r.verdict).toBe('invalid_config')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('denial of service guards', () => {
  it('blocks regex and quadratic keywords that untrusted input could abuse', () => {
    const bad = { type: 'object', properties: { a: { type: 'string', pattern: '(a+)+$' }, b: { type: 'array', uniqueItems: true } }, patternProperties: { '^x': {} } }
    expect(findDisallowedSchemaKeywords(bad).length).toBe(3)
    const c = cfg()
    c.rules = [{ id: 's', type: 'json_schema', version: 1, label: 's', config: { schema: bad } }]
    expect(validateEvaluatorConfig(c).ok).toBe(false)
  })
  it('a catastrophic-backtracking pattern cannot be configured, so a hostile deliverable returns promptly', async () => {
    const c = cfg()
    c.rules = [{ id: 's', type: 'json_schema', version: 1, label: 's', config: { schema: { type: 'object', properties: { a: { type: 'string', pattern: '(a+)+$' } } } } }]
    const t0 = Date.now()
    const r = await evaluate(c, ctx(JSON.stringify({ a: 'a'.repeat(40) + '!' })))
    expect(r.verdict).toBe('invalid_config')
    expect(Date.now() - t0).toBeLessThan(1000)
  })
  it('rejects a deliverable above the size cap without parsing it', async () => {
    const huge = '[' + '0,'.repeat(MAX_DELIVERABLE_BYTES) + '0]'
    const t0 = Date.now()
    const r = await evaluate(cfg(), ctx(huge))
    expect(r.verdict).toBe('reject')
    expect(r.checks.find((c) => c.ruleId === 'r_json')?.result).toBe('fail')
    expect(Date.now() - t0).toBeLessThan(3000)
  })
  it('survives deeply nested JSON', async () => {
    const deep = '['.repeat(100_000) + ']'.repeat(100_000)
    const r = await evaluate(cfg(), ctx(deep))
    expect(r.verdict).toBe('reject')
  })
  it('refuses oversized imports before parsing', () => {
    const r = safeJson('x'.repeat(MAX_IMPORT_CHARS + 1))
    expect(r.ok).toBe(false)
  })
})

describe('evidence tampering', () => {
  async function bundle() {
    const e = await evaluate(cfg(), { ...ctx('{"title":"x"}'), declaredHash: await sha256Hex('{"title":"x"}') })
    return buildEvidence({ evaluation: e, jobId: '1', timestamp: '2026-01-01T00:00:00.000Z', runId: 'run_test' })
  }
  it('detects an edit to any covered field', async () => {
    const b = await bundle()
    for (const edit of [(x: typeof b) => (x.jobId = '2'), (x: typeof b) => (x.deliverableHash = 'f'.repeat(64)), (x: typeof b) => (x.timestamp = '2027-01-01T00:00:00.000Z'), (x: typeof b) => (x.checks[0].explanation = 'changed'), (x: typeof b) => x.checks.pop()]) {
      const t = structuredClone(b)
      edit(t)
      expect((await verifyEvidence(t)).integrityOk).toBe(false)
    }
  })
  it('catches a forged verdict even when the hash is recomputed', async () => {
    const b = await bundle()
    expect(b.result).toBe('reject')
    const forged = structuredClone(b)
    forged.result = 'complete'
    forged.integrity.hash = await computeIntegrityHash(forged)
    const v = await verifyEvidence(forged)
    expect(v.integrityOk).toBe(true)
    expect(v.consistencyIssues.length).toBeGreaterThan(0)
    expect(v.ok).toBe(false)
  })
  it('KNOWN LIMITATION: a fully consistent forgery with a recomputed hash verifies, because bundles are unsigned', async () => {
    const b = await bundle()
    const forged = structuredClone(b)
    forged.checks = forged.checks.map((c) => ({ ...c, result: 'pass' as const }))
    forged.result = 'complete'
    forged.integrity.hash = await computeIntegrityHash(forged)
    expect((await verifyEvidence(forged)).ok).toBe(true)
  })
  it('rejects unsafe run IDs that could be used in a download filename', async () => {
    const b = await bundle()
    const t = structuredClone(b)
    t.runId = '../../etc/passwd'
    expect((await verifyEvidence(t)).schemaOk).toBe(false)
  })
})

describe('RPC failure handling', () => {
  it('retries a transient rate-limit error and then succeeds', async () => {
    let n = 0
    const out = await withRetry(() => {
      n++
      return n < 3 ? Promise.reject(new Error('Request exceeds defined limit.')) : Promise.resolve('ok')
    }, 3, 1)
    expect(out).toBe('ok')
    expect(n).toBe(3)
  })
  it('does not retry a deterministic failure', async () => {
    let n = 0
    await expect(withRetry(() => { n++; return Promise.reject(new Error('execution reverted')) }, 3, 1)).rejects.toThrow('execution reverted')
    expect(n).toBe(1)
  })
  it('reports a missing contract instead of throwing an obscure error', async () => {
    const client = { getCode: () => Promise.resolve('0x'), getBlock: () => Promise.resolve({ number: 1n, timestamp: 1n }), call: () => Promise.resolve({ data: '0x' }) }
    await expect(fetchJob(client as never, '0x0000000000000000000000000000000000000001', 1n)).rejects.toThrow('No contract code')
  })
  it('reports a job that does not exist', async () => {
    const zero = '0x' + '00'.repeat(32 * 11) // decodes as an empty record under some layouts
    const client = { getCode: () => Promise.resolve('0x6000'), getBlock: () => Promise.resolve({ number: 1n, timestamp: 1n }), call: () => Promise.resolve({ data: zero }) }
    await expect(fetchJob(client as never, '0x0000000000000000000000000000000000000001', 1n)).rejects.toThrow()
  })
})

describe('probeAction classifies RPC failures separately from reverts', () => {
  const job = { action: 'complete' as const, from: '0x0000000000000000000000000000000000000001' as const, jobId: 1n, profile: 'arc-reference' as const }
  const addr = '0x0000000000000000000000000000000000000002' as const
  it('treats a rate limit as unavailable, not as a revert', async () => {
    const client = { call: () => Promise.reject(Object.assign(new Error('HTTP request failed. Status: 429'), { shortMessage: 'HTTP request failed.' })) }
    const r = await probeAction(client as never, addr, job)
    expect(r.outcome).toBe('unavailable')
  })
  it('treats a decoded custom error as a revert and names it', async () => {
    const err = Object.assign(new Error('Execution reverted'), { shortMessage: 'Execution reverted with reason', data: '0x71c8f460' })
    const client = { call: () => Promise.reject(err) }
    const r = await probeAction(client as never, addr, job)
    expect(r.outcome).toBe('revert')
    expect(r.message).toContain('InvalidJob')
  })
  it('treats a successful eth_call as success', async () => {
    const client = { call: () => Promise.resolve({ data: '0x' }) }
    expect((await probeAction(client as never, addr, job)).outcome).toBe('success')
  })
})

describe('event scan range handling', () => {
  it('shrinks the range at once when the node says it is too large, without pausing', async () => {
    const { fetchJobEvents } = await import('@/chain/erc8183')
    const sizes: number[] = []
    const client = {
      getBlockNumber: () => Promise.resolve(100_000n),
      getBlock: () => Promise.resolve({ timestamp: 1n }),
      request: ({ params }: { params: Array<{ fromBlock: string; toBlock: string }> }) => {
        const size = Number(BigInt(params[0].toBlock) - BigInt(params[0].fromBlock) + 1n)
        sizes.push(size)
        return size > 2500 ? Promise.reject(Object.assign(new Error('requested range too large'), { shortMessage: 'requested range too large' })) : Promise.resolve([])
      },
    }
    const t0 = Date.now()
    const scan = await fetchJobEvents(client as never, '0x0000000000000000000000000000000000000002', 1n, { lookback: 10_000n })
    expect(sizes[0]).toBe(5000)
    expect(sizes.some((s) => s <= 2500)).toBe(true)
    expect(scan.toBlock).toBe(100_000n)
    expect(Date.now() - t0).toBeLessThan(600) // no 700 ms pauses were taken
  })
})
