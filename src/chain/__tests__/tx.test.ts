import { describe, expect, it } from 'vitest'
import { classifySendError, waitForReceipt, type ReceiptClient } from '../tx'

const err = (over: Record<string, unknown>): Error => Object.assign(new Error(typeof over.message === 'string' ? over.message : 'x'), over)

describe('classifySendError', () => {
  it('recognises a declined wallet request, by code and by text, including inside a cause chain', () => {
    expect(classifySendError(err({ code: 4001 })).kind).toBe('rejected')
    expect(classifySendError(err({ name: 'UserRejectedRequestError', message: 'User rejected the request.' })).kind).toBe('rejected')
    expect(classifySendError(err({ message: 'outer', cause: err({ code: 4001 }) })).kind).toBe('rejected')
    expect(classifySendError(err({ message: 'MetaMask Tx Signature: User denied transaction signature.' })).kind).toBe('rejected')
  })
  it('separates funds, network and RPC problems from unknown ones, and says nothing was sent only when that is true', () => {
    expect(classifySendError(err({ message: 'insufficient funds for gas * price + value' })).kind).toBe('insufficient-funds')
    expect(classifySendError(err({ shortMessage: 'The current chain of the wallet (id: 1) does not match the target chain for the transaction (id: 5042002)' })).kind).toBe('wrong-chain')
    const rpc = classifySendError(err({ message: 'HTTP request failed. Status: 429' }))
    expect(rpc.kind).toBe('rpc')
    expect(rpc.message).toMatch(/may or may not/)
    expect(classifySendError(err({ code: 4001 })).message).toMatch(/Nothing was sent/)
    expect(classifySendError('weird').kind).toBe('unknown')
    expect(classifySendError(undefined).message).toMatch(/could not be sent/)
  })
})

describe('waitForReceipt', () => {
  const clock = () => { let t = 0; return { now: () => t, sleep: (ms: number) => { t += ms; return Promise.resolve() } } }

  it('keeps asking while the receipt does not exist, then returns it', async () => {
    let calls = 0
    const client: ReceiptClient = { getTransactionReceipt: () => (++calls < 4 ? Promise.reject(new Error('Transaction receipt with hash "0x1" could not be found.')) : Promise.resolve({ status: 'success', contractAddress: '0x1' })) }
    const out = await waitForReceipt(client, '0x1', { ...clock(), intervalMs: 10 })
    expect(out.kind).toBe('receipt')
    expect(calls).toBe(4)
    if (out.kind === 'receipt') expect(out.rpcErrors).toBe(0)
  })

  it('counts RPC errors instead of treating them as an answer, and never invents a success on timeout', async () => {
    const client: ReceiptClient = { getTransactionReceipt: () => Promise.reject(new Error('HTTP request failed. Status: 429')) }
    const out = await waitForReceipt(client, '0x1', { ...clock(), timeoutMs: 1000, intervalMs: 100 })
    expect(out.kind).toBe('timeout')
    expect(out.rpcErrors).toBeGreaterThan(5)
  })

  it('returns a reverted receipt as it is, so the caller can record a failure', async () => {
    const out = await waitForReceipt({ getTransactionReceipt: () => Promise.resolve({ status: 'reverted' }) }, '0x1', clock())
    expect(out.kind === 'receipt' && out.receipt.status).toBe('reverted')
  })

  it('reports progress', async () => {
    const ticks: number[] = []
    await waitForReceipt({ getTransactionReceipt: () => Promise.reject(new Error('not found')) }, '0x1', { ...clock(), timeoutMs: 500, intervalMs: 100, onTick: (t) => ticks.push(t) })
    expect(ticks.length).toBeGreaterThan(3)
  })
})
