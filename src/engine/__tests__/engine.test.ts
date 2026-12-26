import { describe, expect, it } from 'vitest'
import {
  BUILTIN_SCENARIOS,
  CONFORMANCE_CASES,
  TEMPLATES,
  buildEvidence,
  canonicalize,
  compareEvidence,
  compareRuns,
  diffConfigs,
  evaluate,
  getTemplate,
  runConfigConformance,
  runConformance,
  runSuite,
  runTestCase,
  sha256Hex,
  toJUnit,
  validateEvaluatorConfig,
  verifyEvidence,
  VALID_REPORT,
  SAMPLE_BASE_TIME,
  SAMPLE_EXPIRY,
  applyAction,
  sampleJob,
} from '..'

const template = getTemplate('api-research-report')!
const config = () => template.build('2026-01-01T00:00:00.000Z')

describe('hashing', () => {
  it('computes the known SHA-256 of "abc"', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
  it('canonicalizes key order', () => {
    expect(canonicalize({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}')
  })
})

describe('config validation', () => {
  it('accepts every built-in template', () => {
    for (const t of TEMPLATES) expect(validateEvaluatorConfig(t.build()).ok, t.id).toBe(true)
  })
  it('rejects every invalid configuration in the config conformance suite', () => {
    for (const r of runConfigConformance()) expect(r.status, r.caseId).toBe('PASS')
  })
})

describe('evaluator', () => {
  const ctx = async (raw: string) => ({
    rawDeliverable: raw,
    declaredHash: await sha256Hex(raw),
    submittedAt: SAMPLE_BASE_TIME + 3600,
    evaluatedAt: SAMPLE_BASE_TIME + 7200,
    jobExpiredAt: SAMPLE_EXPIRY,
  })
  it('completes a valid report and records per-rule results', async () => {
    const r = await evaluate(config(), await ctx(VALID_REPORT))
    expect(r.verdict).toBe('complete')
    expect(r.checks).toHaveLength(7)
    expect(r.checks.every((c) => c.result === 'pass' && c.explanation.length > 0)).toBe(true)
  })
  it('is deterministic', async () => {
    const c = await ctx(VALID_REPORT)
    const cfg = config()
    expect(await evaluate(cfg, c)).toEqual(await evaluate(cfg, c))
  })
  it('rejects malformed JSON with a failure on every JSON rule', async () => {
    const r = await evaluate(config(), await ctx('{"title":'))
    expect(r.verdict).toBe('reject')
    expect(r.checks.filter((c) => c.result === 'fail').map((c) => c.ruleId)).toEqual(['r_json', 'r_fields', 'r_sources', 'r_placeholder'])
  })
  it('refuses to evaluate with an invalid config', async () => {
    const bad = { ...config(), rules: [] }
    expect((await evaluate(bad, await ctx(VALID_REPORT))).verdict).toBe('invalid_config')
  })
  it('verifies manifest file hashes when contents are supplied', async () => {
    const cfg = getTemplate('file-submission')!.build()
    const file = 'hello'
    const manifest = JSON.stringify({ files: [{ path: 'README.md', sha256: await sha256Hex('different') }] })
    const r = await evaluate(cfg, { ...(await ctx(manifest)), files: { 'README.md': file }, metadata: { submitter: '0xabc', sizeBytes: 10 } })
    expect(r.checks.find((c) => c.ruleId === 'r_manifest')?.result).toBe('fail')
  })
})

describe('simulation scenarios', () => {
  it('every built-in scenario matches its expectation by executing the engine', async () => {
    for (const t of BUILTIN_SCENARIOS) {
      const res = await runTestCase(t, config())
      expect(res.status, `${t.name}: ${res.failureReason}`).toBe('PASS')
    }
  })
  it('flags a failing expectation instead of hardcoding PASS', async () => {
    const wrong = { ...BUILTIN_SCENARIOS[0], expected: { ...BUILTIN_SCENARIOS[0].expected, outcome: 'reject' as const, finalState: 'Rejected' as const } }
    const res = await runTestCase(wrong, config())
    expect(res.status).toBe('FAIL')
    expect(res.failureReason).toContain('Expected outcome')
  })
  it('detects a regression when the evaluator changes', async () => {
    const base = await runSuite('s', BUILTIN_SCENARIOS, config())
    const weaker = config()
    weaker.rules = weaker.rules.filter((r) => r.id !== 'r_hash')
    const cur = await runSuite('s', BUILTIN_SCENARIOS, weaker)
    const rep = compareRuns(base, cur)
    expect(rep.regressions).toContain('s05')
    expect(diffConfigs(config(), weaker).some((d) => d.kind === 'removed' && d.ruleId === 'r_hash')).toBe(true)
    expect(toJUnit(cur)).toContain('<failure')
  })
})

describe('state machine conformance', () => {
  it('passes the full spec-derived matrix', () => {
    expect(CONFORMANCE_CASES.length).toBeGreaterThan(150)
    const failures = runConformance().filter((r) => r.status === 'FAIL')
    expect(failures.map((f) => f.caseId)).toEqual([])
  })
  it('does not allow complete on a Funded job', () => {
    expect(applyAction(sampleJob('Funded'), 'complete', 'evaluator', SAMPLE_BASE_TIME).ok).toBe(false)
  })
})

describe('evidence', () => {
  it('round-trips and detects tampering', async () => {
    const evaluation = await evaluate(config(), {
      rawDeliverable: VALID_REPORT,
      declaredHash: await sha256Hex(VALID_REPORT),
      submittedAt: SAMPLE_BASE_TIME + 100,
      evaluatedAt: SAMPLE_BASE_TIME + 200,
      jobExpiredAt: SAMPLE_EXPIRY,
    })
    const bundle = await buildEvidence({ evaluation, jobId: 'sample-1' })
    const ok = await verifyEvidence(structuredClone(bundle))
    expect(ok.ok).toBe(true)

    const tampered = structuredClone(bundle)
    tampered.verdictReason = 'edited'
    const bad = await verifyEvidence(tampered)
    expect(bad.integrityOk).toBe(false)

    const flipped = structuredClone(bundle)
    flipped.checks[0].result = 'fail'
    expect((await verifyEvidence(flipped)).integrityOk).toBe(false)

    expect(compareEvidence(bundle, { ...bundle, result: 'reject' })).toEqual([{ field: 'result', a: 'complete', b: 'reject' }])
    expect((await verifyEvidence({ nope: true })).schemaOk).toBe(false)
  })
})
