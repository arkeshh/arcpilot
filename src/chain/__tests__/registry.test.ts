import { describe, expect, it } from 'vitest'
import { canonicalConfigHash, evaluatorSalt, getTemplate } from '@/engine'
import type { Address, Hex } from 'viem'
import { REGISTRY_ARTIFACT } from '../registryArtifact'
import { evaluatorIdFor, verifyRegistration, type RegistryClient, type ExpectedRegistration } from '../registry'

const REG = '0x7000000000000000000000000000000000000001' as Address
const OWNER = '0x1111111111111111111111111111111111111111' as Address
const OTHER = '0x2222222222222222222222222222222222222222' as Address
const ZERO = '0x0000000000000000000000000000000000000000'
const code = REGISTRY_ARTIFACT.deployedBytecode

interface Fake { chainId?: number; code?: string; owner?: Address; count?: number; versions: Array<{ hash: Hex; meta?: Hex; at?: number; deprecated?: boolean }>; fail?: string; failChain?: boolean; failCode?: boolean }

/** An in-memory stand-in for the registry's read functions, so every branch of the verifier can be driven. */
function fake(f: Fake): RegistryClient {
  return {
    getChainId: () => (f.failChain ? Promise.reject(new Error('RPC down')) : Promise.resolve(f.chainId ?? 5042002)),
    getCode: () => (f.failCode ? Promise.reject(new Error('RPC down')) : Promise.resolve(f.code ?? code)),
    getBlockNumber: () => Promise.resolve(123n),
    readContract: ({ functionName, args }) => {
      if (f.fail === functionName) return Promise.reject(new Error('HTTP 429'))
      const a = args ?? []
      if (functionName === 'evaluatorIdFor') return Promise.resolve(evaluatorIdFor(a[0] as Address, a[1] as Hex))
      if (functionName === 'getEvaluator') return Promise.resolve([f.owner ?? ZERO, 1_700_000_000n, f.count ?? f.versions.length])
      if (functionName === 'getVersion') {
        const v = f.versions[Number(a[1]) - 1]
        if (!v || Number(a[1]) < 1) return Promise.reject(new Error('The contract function "getVersion" reverted with the following signature: VersionNotFound()'))
        return Promise.resolve([v.hash, v.meta ?? '0x00', BigInt(v.at ?? 1_700_000_100), v.deprecated ?? false])
      }
      if (functionName === 'versionOf') return Promise.resolve(f.versions.findIndex((v) => v.hash.toLowerCase() === String(a[1]).toLowerCase()) + 1)
      return Promise.reject(new Error(`unexpected ${functionName}`))
    },
  }
}

const H1: Hex = `0x${'a1'.repeat(32)}`
const H2: Hex = `0x${'b2'.repeat(32)}`
const SALT = evaluatorSalt('e1')
const base: ExpectedRegistration = { chainId: 5042002, registry: REG, owner: OWNER, salt: SALT, configHash: H1, version: 1 }
const ok: Fake = { owner: OWNER, versions: [{ hash: H1 }, { hash: H2 }] }
const ids = (r: Awaited<ReturnType<typeof verifyRegistration>>) => Object.fromEntries(r.checks.map((c) => [c.id, c.status]))

describe('registry verification', () => {
  it('registered and current: every check passes and is listed', async () => {
    const r = await verifyRegistration(fake(ok), base)
    expect(r.status).toBe('registered-current')
    expect(ids(r)).toMatchObject({ chain: 'pass', registry: 'pass', 'evaluator-id': 'pass', owner: 'pass', 'version-range': 'pass', 'config-hash': 'pass', 'version-index': 'pass', deprecated: 'pass' })
    expect(r.onchain?.versionCount).toBe(2)
    expect(r.onchain?.readAtBlock).toBe(123n)
    expect(r.proves).toMatch(/does not say who wrote/)
  })

  it('registered but deprecated is never reported as simply valid', async () => {
    const r = await verifyRegistration(fake({ ...ok, versions: [{ hash: H1, deprecated: true }, { hash: H2 }] }), base)
    expect(r.status).toBe('registered-deprecated')
    expect(ids(r).deprecated).toBe('fail')
    expect((await verifyRegistration(fake({ ...ok, versions: [{ hash: H1, deprecated: true }, { hash: H2 }] }), { ...base, configHash: H2, version: 2 })).status).toBe('registered-current')
  })

  it('checks the chain ID everywhere and stops before any contract call', async () => {
    let calls = 0
    const spy = (f: Fake): RegistryClient => ({ ...fake(f), readContract: () => { calls++; return Promise.reject(new Error('should not be called')) } })
    const wrongRecord = await verifyRegistration(spy(ok), { ...base, chainId: 1 })
    expect(wrongRecord.status).toBe('mismatch')
    const wrongRpc = await verifyRegistration(spy({ ...ok, chainId: 84532 }), base)
    expect(wrongRpc.status).toBe('mismatch')
    expect(wrongRpc.checks[0].detail).toMatch(/No contract was called/)
    const wrongWallet = await verifyRegistration(spy(ok), base, { walletChainId: 1 })
    expect(wrongWallet.status).toBe('mismatch')
    expect(wrongWallet.headline).toMatch(/wallet/)
    expect(calls).toBe(0)
    expect((await verifyRegistration(fake(ok), base, { walletChainId: 5042002 })).status).toBe('registered-current')
  })

  it('rejects an invalid address, a missing contract and the wrong contract', async () => {
    expect((await verifyRegistration(fake(ok), { ...base, registry: '0x123' })).status).toBe('mismatch')
    expect((await verifyRegistration(fake({ ...ok, code: '0x' }), base)).status).toBe('mismatch')
    const other = (await verifyRegistration(fake({ ...ok, code: `${code.slice(0, 100)}ff${code.slice(102)}` }), base))
    expect(other.status).toBe('mismatch')
    expect(other.headline).toMatch(/not ArcPilot/)
  })

  it('catches a wrong owner, an unknown evaluator, and a salt that does not belong to the owner', async () => {
    const wrongOwner = await verifyRegistration(fake({ ...ok, owner: OTHER }), base)
    expect(wrongOwner.status).toBe('mismatch')
    expect(wrongOwner.checks.find((c) => c.id === 'owner')?.detail).toContain(OTHER)
    expect((await verifyRegistration(fake({ owner: ZERO, versions: [] }), base)).status).toBe('not-registered')
    const idOfOther = evaluatorIdFor(OTHER, SALT)
    const forged = await verifyRegistration(fake(ok), { ...base, evaluatorId: idOfOther })
    expect(forged.status).toBe('mismatch')
    expect(ids(forged)['evaluator-id']).toBe('fail')
    expect((await verifyRegistration(fake(ok), { ...base, salt: undefined, evaluatorId: evaluatorIdFor(OWNER, SALT) })).status).toBe('registered-current')
    expect((await verifyRegistration(fake(ok), { ...base, salt: undefined })).status).toBe('mismatch')
  })

  it('catches a wrong version number, a wrong hash, and a hash registered under another version', async () => {
    for (const version of [0, 3, -1, 1.5, Number.NaN, 2 ** 32]) expect((await verifyRegistration(fake(ok), { ...base, version })).status, `v${version}`).toBe('not-registered')
    const wrongHash = await verifyRegistration(fake(ok), { ...base, configHash: H2, version: 1 })
    expect(wrongHash.status).toBe('mismatch')
    expect(wrongHash.checks.find((c) => c.id === 'config-hash')?.detail).toContain(H1)
    // the hash at the version matches, but the reverse index says it is registered as another version (a corrupted or hostile registry)
    const client = fake(ok)
    const lying: RegistryClient = { ...client, readContract: (a) => (a.functionName === 'versionOf' ? Promise.resolve(2) : client.readContract(a)) }
    const idx = await verifyRegistration(lying, base)
    expect(idx.status).toBe('mismatch')
    expect(idx.headline).toMatch(/different version/)
  })

  it('recomputes the hash from a supplied configuration', async () => {
    const t = getTemplate('api-research-report')
    if (!t) throw new Error('template missing')
    const config = t.build()
    const { hash } = await canonicalConfigHash(config)
    const exp = { ...base, configHash: hash, config }
    const live: Fake = { owner: OWNER, versions: [{ hash }] }
    expect((await verifyRegistration(fake(live), exp)).status).toBe('registered-current')
    const edited = structuredClone(config)
    edited.rules[0].label = 'edited after registering'
    const r = await verifyRegistration(fake(live), { ...exp, config: edited })
    expect(r.status).toBe('mismatch')
    expect(ids(r)['config-recompute']).toBe('fail')
  })

  it('a failed read is unavailable, never a negative result', async () => {
    expect((await verifyRegistration(fake({ ...ok, failChain: true }), base)).status).toBe('unavailable')
    expect((await verifyRegistration(fake({ ...ok, failCode: true }), base)).status).toBe('unavailable')
    for (const fn of ['evaluatorIdFor', 'getEvaluator', 'getVersion', 'versionOf']) {
      const r = await verifyRegistration(fake({ ...ok, fail: fn }), base)
      expect(r.status, fn).toBe('unavailable')
      expect(r.headline).toMatch(/not|could not/i)
    }
  })

  it('derives the same evaluator ID the contract does', () => {
    expect(evaluatorIdFor(OWNER, SALT)).toMatch(/^0x[0-9a-f]{64}$/)
    expect(evaluatorIdFor(OWNER, SALT)).not.toBe(evaluatorIdFor(OTHER, SALT))
  })
})
