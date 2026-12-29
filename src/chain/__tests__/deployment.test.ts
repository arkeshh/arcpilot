// @vitest-environment jsdom
import { toFunctionSelector, type PublicClient } from 'viem'
import { describe, expect, it } from 'vitest'
import { EIP1967_IMPL_SLOT, inspectDeployment, VERIFIED_IMPLEMENTATIONS } from '../erc8183'
import { rpcFor } from '../rpc'
import { actions, DEFAULT_SETTINGS, isAcceptableRpcUrl, sanitize } from '@/store/store'
import { getTemplate } from '@/engine/templates'

const pad = (a: string) => `0x${'0'.repeat(24)}${a.toLowerCase().replace('0x', '')}`
const sel = (sig: string) => toFunctionSelector(sig).slice(2)
const fake = (storage: string, code: string) =>
  ({ getStorageAt: ({ slot }: { slot: string }) => Promise.resolve(slot === EIP1967_IMPL_SLOT ? storage : '0x' + '0'.repeat(64)), getCode: () => Promise.resolve(code) }) as unknown as PublicClient

const VERIFIED = Object.keys(VERIFIED_IMPLEMENTATIONS)[0]
const OTHER = '0x1111111111111111111111111111111111111111'

describe('which code answers at an address', () => {
  it('recognizes the implementation the matrix was checked against and reads the two-argument fund as the reference ABI', async () => {
    const d = await inspectDeployment(fake(pad(VERIFIED), `0x6080${sel('fund(uint256,bytes)')}00`), '0x0747EEf0706327138c69792bF28Cd525089e4583')
    expect(d.isProxy).toBe(true)
    expect(d.recognized).toBe(true)
    expect(d.implementation?.toLowerCase()).toBe(VERIFIED)
    expect(d.fund).toBe('two-argument')
    expect(d.detectedProfile).toBe('arc-reference')
  })

  it('flags an upgraded proxy as unrecognized instead of trusting the matrix', async () => {
    const d = await inspectDeployment(fake(pad(OTHER), `0x6080${sel('fund(uint256,uint256,bytes)')}00`), '0x0747EEf0706327138c69792bF28Cd525089e4583')
    expect(d.recognized).toBe(false)
    expect(d.detectedProfile).toBe('spec-draft')
    expect(d.note).toMatch(/not checked against/)
  })

  it('does not guess an ABI when neither fund selector is present, and handles a contract that is not a proxy', async () => {
    const d = await inspectDeployment(fake('0x' + '0'.repeat(64), '0x6080deadbeef'), OTHER)
    expect(d.isProxy).toBe(false)
    expect(d.recognized).toBe(false)
    expect(d.fund).toBe('none')
    expect(d.detectedProfile).toBeUndefined()
  })
})

describe('custom RPC setting', () => {
  it('accepts https and localhost http, refuses anything else', () => {
    expect(isAcceptableRpcUrl('https://example.org/rpc')).toBe(true)
    expect(isAcceptableRpcUrl('http://localhost:8545')).toBe(true)
    expect(isAcceptableRpcUrl('http://example.org/rpc')).toBe(false)
    expect(isAcceptableRpcUrl('javascript:alert(1)')).toBe(false)
    expect(isAcceptableRpcUrl('not a url')).toBe(false)
  })

  it('drops an unusable saved URL when loading and falls back to the registry RPC', () => {
    const base = { configs: [{ ...getTemplate('api-research-report')!.build(), id: 'c1' }] }
    expect(sanitize({ ...base, settings: { arcTestnetRpc: 'http://evil.example/rpc' } })!.settings.arcTestnetRpc).toBe('')
    expect(sanitize({ ...base, settings: { arcTestnetRpc: 'https://ok.example/rpc' } })!.settings.arcTestnetRpc).toBe('https://ok.example/rpc')
    expect(sanitize(base)!.settings).toEqual(DEFAULT_SETTINGS)
  })

  it('uses the custom RPC only for Arc Testnet', () => {
    const registry = rpcFor(5042002)
    expect(registry).toBeTruthy()
    actions.setSettings({ arcTestnetRpc: 'https://mine.example/rpc' })
    expect(rpcFor(5042002)).toBe('https://mine.example/rpc')
    // An unacceptable URL is dropped, never kept as a silently insecure endpoint.
    actions.setSettings({ arcTestnetRpc: 'http://not-allowed.example' })
    expect(rpcFor(5042002)).toBe(registry)
    actions.setSettings({ arcTestnetRpc: 'https://mine.example/rpc' })
    actions.setSettings({ arcTestnetRpc: '' })
    expect(rpcFor(5042002)).toBe(registry)
  })
})
