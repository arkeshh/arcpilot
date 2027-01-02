import { describe, expect, it } from 'vitest'
import { REGISTRY_ARTIFACT } from '../registryArtifact'
import { compareRuntime, explorerRecord, maskRanges, splitMetadata, verifyCreation, verifyDeployment, type CodeArtifact } from '../bytecode'

const A = REGISTRY_ARTIFACT as unknown as CodeArtifact
const runtime = A.deployedBytecode.slice(2)
const flip = (hex: string, byte: number) => hex.slice(0, byte * 2) + (parseInt(hex.slice(byte * 2, byte * 2 + 2), 16) ^ 0xff).toString(16).padStart(2, '0') + hex.slice(byte * 2 + 2)
const status = (r: ReturnType<typeof compareRuntime>, id: string) => r.checks.find((c) => c.id === id)?.status

describe('metadata trailer', () => {
  it('decodes the compiler version and an IPFS hash from the real artifact', () => {
    const s = splitMetadata(A.deployedBytecode)
    expect(s.error).toBeUndefined()
    expect(s.metadata?.solc).toBe('0.8.28')
    expect(s.metadata?.ipfs).toMatch(/^[0-9a-f]{68}$/)
    expect(s.executable.length + (s.trailerHex?.length ?? 0) + 4).toBe(runtime.length)
  })
  it('reports (does not hide) a trailer whose length lies or that is not CBOR', () => {
    expect(splitMetadata(`${runtime.slice(0, -4)}ffff`).error).toMatch(/does not fit/)
    expect(splitMetadata('0x6080').error).toMatch(/too short/)
    expect(splitMetadata('0xzz').error).toMatch(/not valid hexadecimal/)
    expect(splitMetadata(`0x${'00'.repeat(10)}0003`).error).toMatch(/does not decode/)
  })
})

describe('runtime comparison', () => {
  it('is exact for the same build, with or without a 0x prefix and in upper case', () => {
    for (const code of [A.deployedBytecode, runtime, runtime.toUpperCase()]) {
      const r = compareRuntime(code, A)
      expect(r.verdict).toBe('exact')
      expect(status(r, 'executable')).toBe('pass')
    }
  })

  it('fails on a one-byte difference in executable code and says where', () => {
    const exec = splitMetadata(runtime).executable.length / 2
    for (const at of [0, 100, exec - 1]) {
      const r = compareRuntime(flip(runtime, at), A)
      expect(r.verdict).toBe('mismatch')
      expect(r.checks.find((c) => c.id === 'executable')?.detail).toContain(`byte ${at}`)
    }
  })

  it('same code with a different metadata hash is reported as such, not as exact and not as a mismatch', () => {
    const s = splitMetadata(runtime)
    const trailerStart = s.executable.length / 2
    const r = compareRuntime(flip(runtime, trailerStart + 10), A)
    expect(r.verdict).toBe('same-code-different-metadata')
    expect(status(r, 'executable')).toBe('pass')
    expect(status(r, 'metadata-hash')).toBe('info')
  })

  it('treats a missing contract, an unreadable trailer and appended bytes as failures', () => {
    expect(compareRuntime('0x', A).verdict).toBe('no-code')
    expect(compareRuntime('', A).verdict).toBe('no-code')
    expect(compareRuntime(`${runtime.slice(0, -4)}ffff`, A).verdict).toBe('mismatch')
    expect(compareRuntime(`${runtime}00`, A).verdict).toBe('mismatch')
    expect(compareRuntime(runtime.slice(0, 200), A).verdict).toBe('mismatch')
  })

  it('masks immutable ranges in both codes and reports the on-chain values', () => {
    const withImmutable: CodeArtifact = { ...A, immutableReferences: { '7': [{ start: 20, length: 32 }] } }
    const patched = runtime.slice(0, 40) + 'ab'.repeat(32) + runtime.slice(40 + 64)
    const r = compareRuntime(patched, withImmutable)
    expect(r.verdict).toBe('exact')
    expect(r.immutableValues).toEqual([{ start: 20, length: 32, value: `0x${'ab'.repeat(32)}` }])
    // the same patched code is a mismatch when the artifact says there is nothing to mask
    expect(compareRuntime(patched, A).verdict).toBe('mismatch')
    // a change outside the masked range is still caught
    expect(compareRuntime(flip(patched, 100), withImmutable).verdict).toBe('mismatch')
    expect(maskRanges('0x00112233', [{ start: 1, length: 2 }])).toBe('00000033')
    const outside: CodeArtifact = { ...A, immutableReferences: { '1': [{ start: 99999, length: 32 }] } }
    expect(compareRuntime(runtime, outside).verdict).toBe('cannot-verify')
  })

  it('will not guess when the artifact has linked-library placeholders', () => {
    const linked: CodeArtifact = { ...A, linkReferences: { 'Lib.sol': { Lib: [{ start: 5, length: 20 }] } } }
    expect(compareRuntime(runtime, linked).verdict).toBe('cannot-verify')
  })
})

describe('creation check', () => {
  const addr = '0x1111111111111111111111111111111111111111'
  const mk = (over: Record<string, unknown> = {}, rec: Record<string, unknown> = {}) => ({
    getTransaction: () => Promise.resolve({ hash: '0x1', to: null, input: A.bytecode, ...over }),
    getTransactionReceipt: () => Promise.resolve({ status: 'success', contractAddress: addr, ...rec }),
  })
  const ids = async (c: ReturnType<typeof mk>) => Object.fromEntries((await verifyCreation(c, '0x1', addr, A)).map((x) => [x.id, x.status]))

  it('passes only when the input, recipient, status and address all agree', async () => {
    expect(await ids(mk())).toEqual({ 'creation-status': 'pass', 'creation-to': 'pass', 'creation-input': 'pass', 'creation-address': 'pass' })
    expect((await ids(mk({ input: `${A.bytecode}00` })))['creation-input']).toBe('fail')
    expect((await ids(mk({ to: addr })))['creation-to']).toBe('fail')
    expect((await ids(mk({}, { status: 'reverted' })))['creation-status']).toBe('fail')
    expect((await ids(mk({}, { contractAddress: '0x2222222222222222222222222222222222222222' })))['creation-address']).toBe('fail')
    expect((await ids(mk({}, { contractAddress: addr.toUpperCase().replace('0X', '0x') })))['creation-address']).toBe('pass')
  })
  it('says unavailable, not failed, when the transaction cannot be read', async () => {
    const c = { getTransaction: () => Promise.reject(new Error('rate limited')), getTransactionReceipt: () => Promise.reject(new Error('rate limited')) }
    const out = await verifyCreation(c, '0x1', addr, A)
    expect(out).toHaveLength(1)
    expect(out[0].status).toBe('unavailable')
  })
})

describe('explorer record', () => {
  const body = (o: object) => ({ ok: true, status: 200, json: () => Promise.resolve(o) }) as unknown as Response
  const f = (r: Response | Error): typeof fetch => () => (r instanceof Error ? Promise.reject(r) : Promise.resolve(r))
  const same = { is_verified: true, compiler_version: 'v0.8.28+commit.7893614a', evm_version: 'cancun', optimization_enabled: true, optimization_runs: 200 }
  it('passes only when the explorer record uses the same settings', async () => {
    expect((await explorerRecord(5042002, '0x1', A, f(body(same)))).check.status).toBe('pass')
    for (const diff of [{ compiler_version: 'v0.8.20+commit.a1b79de6' }, { evm_version: 'paris' }, { optimization_runs: 1 }, { optimization_enabled: false }]) {
      const r = await explorerRecord(5042002, '0x1', A, f(body({ ...same, ...diff })))
      expect(r.verified).toBe(true)
      expect(r.check.status).toBe('info')
    }
  })
  it('reports unverified, absent and unreadable explorers differently', async () => {
    expect((await explorerRecord(5042002, '0x1', A, f(body({ is_verified: false })))).verified).toBe(false)
    expect((await explorerRecord(5042002, '0x1', A, f({ ok: false, status: 404 } as Response))).verified).toBe(false)
    const down = await explorerRecord(5042002, '0x1', A, f(new Error('blocked by CORS')))
    expect(down.verified).toBeNull()
    expect(down.check.status).toBe('unavailable')
    expect((await explorerRecord(5042002, '0x1', A, f({ ok: false, status: 500 } as Response))).check.status).toBe('unavailable')
    expect((await explorerRecord(999999, '0x1', A, f(body(same)))).check.status).toBe('unavailable')
  })
})

describe('whole deployment verification', () => {
  it('combines the checks, and an unreadable RPC is not a negative result', async () => {
    const ok = await verifyDeployment({ client: { getCode: () => Promise.resolve(A.deployedBytecode) }, chainId: 5042002, address: '0x1', artifact: A, skipExplorer: true })
    expect(ok.verdict).toBe('exact')
    const down = await verifyDeployment({ client: { getCode: () => Promise.reject(new Error('timeout')) }, chainId: 5042002, address: '0x1', artifact: A, skipExplorer: true })
    expect(down.verdict).toBe('cannot-verify')
    expect(down.checks[0].status).toBe('unavailable')
  })
})

describe('generated artifact', () => {
  it('is in step with the Foundry build', () => {
    const fs = process.getBuiltinModule('node:fs')
    const path = 'contracts/out/ArcPilotEvaluatorRegistry.sol/ArcPilotEvaluatorRegistry.json'
    if (!fs.existsSync(path)) return // a fresh clone has no build output; run forge build to enable this check
    const forge = JSON.parse(fs.readFileSync(path, 'utf8')) as { bytecode: { object: string }; deployedBytecode: { object: string }; abi: unknown }
    expect(A.bytecode).toBe(forge.bytecode.object)
    expect(A.deployedBytecode).toBe(forge.deployedBytecode.object)
    expect(REGISTRY_ARTIFACT.abi).toEqual(forge.abi)
    expect(A.compiler).toEqual({ solc: '0.8.28', evmVersion: 'cancun', optimizer: true, optimizerRuns: 200, bytecodeHash: 'ipfs' })
  })
})
