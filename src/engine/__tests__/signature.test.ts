import { describe, expect, it } from 'vitest'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import {
  BUILTIN_SCENARIOS, SAMPLE_BASE_TIME, SAMPLE_EXPIRY, VALID_REPORT, attachSignature, bindEvidenceToJob, buildEvidence, evaluate,
  evidenceSigningMessage, getTemplate, sha256Hex, verifyEvidence, type ChainJobFacts, type EvidenceBundle,
} from '@/engine'

async function bundle(): Promise<EvidenceBundle> {
  const cfg = getTemplate('api-research-report')!.build()
  const evaluation = await evaluate(cfg, { rawDeliverable: VALID_REPORT, declaredHash: await sha256Hex(VALID_REPORT), submittedAt: SAMPLE_BASE_TIME + 10, evaluatedAt: SAMPLE_BASE_TIME + 20, jobExpiredAt: SAMPLE_EXPIRY })
  return buildEvidence({ evaluation, jobId: '7', chainId: 5042002, contractAddress: '0x0747EEf0706327138c69792bF28Cd525089e4583' })
}

// A throwaway key generated inside the test. It never touches a network and holds no funds.
const evaluatorKey = privateKeyToAccount(generatePrivateKey())
const otherKey = privateKeyToAccount(generatePrivateKey())

async function signed(by = evaluatorKey, b?: EvidenceBundle) {
  const base = b ?? (await bundle())
  return attachSignature(base, by.address, await by.signMessage({ message: evidenceSigningMessage(base) }))
}

describe('evidence signatures (EIP-191)', () => {
  it('an unsigned bundle verifies but reports that it is unsigned', async () => {
    const r = await verifyEvidence(await bundle())
    expect(r.ok).toBe(true)
    expect(r.signature.present).toBe(false)
  })
  it('a correctly signed bundle verifies and names the signer', async () => {
    const r = await verifyEvidence(await signed())
    expect(r.ok).toBe(true)
    expect(r.signature).toMatchObject({ present: true, valid: true })
    expect(r.signature.recovered?.toLowerCase()).toBe(evaluatorKey.address.toLowerCase())
  })
  it('adding a signature does not change the integrity hash', async () => {
    const b = await bundle()
    expect((await signed(evaluatorKey, b)).integrity.hash).toBe(b.integrity.hash)
  })
  it('rejects a signature made by a different key than the stated signer', async () => {
    const b = await bundle()
    const forged = attachSignature(b, evaluatorKey.address, await otherKey.signMessage({ message: evidenceSigningMessage(b) }))
    const r = await verifyEvidence(forged)
    expect(r.signature.valid).toBe(false)
    expect(r.ok).toBe(false)
  })
  it('a signature cannot be moved to a different bundle', async () => {
    const a = await signed()
    const other = await bundle()
    const moved = { ...other, signature: a.signature }
    expect((await verifyEvidence(moved)).signature.valid).toBe(false)
  })
  it('editing a signed bundle breaks the integrity check', async () => {
    const s = await signed()
    const edited = { ...s, verdictReason: 'edited' }
    const r = await verifyEvidence(edited)
    expect(r.integrityOk).toBe(false)
    expect(r.ok).toBe(false)
  })
  it('rejects malformed signatures at the schema level', async () => {
    const b = await bundle()
    const r = await verifyEvidence({ ...b, signature: { scheme: 'eip191', signer: 'nope', signature: '0x12' } })
    expect(r.schemaOk).toBe(false)
  })
  it('KNOWN LIMITATION: a signature proves key control, not identity or honesty', async () => {
    const attacker = privateKeyToAccount(generatePrivateKey())
    const r = await verifyEvidence(await signed(attacker))
    expect(r.signature.valid).toBe(true) // valid, although the signer is nobody the job knows about
  })
})

const facts = (over: Partial<ChainJobFacts> = {}): ChainJobFacts => ({
  chainId: 5042002, contract: '0x0747EEf0706327138c69792bF28Cd525089e4583', jobId: '7', state: 'Completed', evaluator: evaluatorKey.address, events: [], ...over,
})
const status = (checks: ReturnType<typeof bindEvidenceToJob>, id: string) => checks.find((c) => c.id === id)?.status

describe('binding evidence to an onchain job', () => {
  it('passes the identity checks when bundle and chain agree', async () => {
    const b = await signed()
    const v = await verifyEvidence(b)
    const checks = bindEvidenceToJob(b, facts(), v.signature)
    expect(['chain', 'contract', 'job', 'state', 'signature'].map((id) => status(checks, id))).toEqual(['pass', 'pass', 'pass', 'pass', 'pass'])
  })
  it('fails when the job ID, chain or contract differ', async () => {
    const b = await bundle()
    const checks = bindEvidenceToJob(b, facts({ jobId: '8', chainId: 1, contract: '0x0000000000000000000000000000000000000001' }))
    expect(['chain', 'contract', 'job'].map((id) => status(checks, id))).toEqual(['fail', 'fail', 'fail'])
  })
  it('fails when the verdict contradicts the job state, warns when the job is not finished', async () => {
    const b = await bundle() // verdict: complete
    expect(status(bindEvidenceToJob(b, facts({ state: 'Rejected' })), 'state')).toBe('fail')
    expect(status(bindEvidenceToJob(b, facts({ state: 'Submitted' })), 'state')).toBe('warn')
  })
  it('compares the deliverable commitment and the recorded reason from events', async () => {
    const b = await bundle()
    const ok = bindEvidenceToJob(b, facts({ events: [{ name: 'JobSubmitted', args: { deliverable: `0x${b.deliverableHash}` } }, { name: 'JobCompleted', args: { reason: b.suggestedReason } }] }))
    expect([status(ok, 'deliverable'), status(ok, 'reason')]).toEqual(['pass', 'pass'])
    const diff = bindEvidenceToJob(b, facts({ events: [{ name: 'JobSubmitted', args: { deliverable: `0x${'1'.repeat(64)}` } }, { name: 'JobCompleted', args: { reason: `0x${'0'.repeat(64)}` } }] }))
    expect([status(diff, 'deliverable'), status(diff, 'reason')]).toEqual(['warn', 'warn'])
  })
  it('fails when the bundle is signed by someone other than the job evaluator', async () => {
    const b = await signed(otherKey)
    const v = await verifyEvidence(b)
    expect(status(bindEvidenceToJob(b, facts(), v.signature), 'signature')).toBe('fail')
  })
  it('warns, never passes, when the bundle is unsigned', async () => {
    const b = await bundle()
    expect(status(bindEvidenceToJob(b, facts(), (await verifyEvidence(b)).signature), 'signature')).toBe('warn')
  })
})

describe('sanity: scenarios still exist', () => {
  it('keeps the 12 built-in scenarios', () => expect(BUILTIN_SCENARIOS).toHaveLength(12))
})
