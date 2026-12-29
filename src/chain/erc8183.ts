import {
  createPublicClient,
  decodeErrorResult,
  decodeEventLog,
  toFunctionSelector,
  decodeFunctionResult,
  encodeFunctionData,
  http,
  pad,
  toHex,
  type Abi,
  type Hex,
  type PublicClient,
} from 'viem'
import type { Action, Address, JobSnapshot } from '@/engine/types'
import { JOB_STATES, ZERO_ADDRESS } from '@/engine/types'

/**
 * Read-only ERC-8183 adapter. ERC-8183 is a DRAFT: ABIs differ between implementations, so every decode below
 * is validated and the layout that matched is reported to the user. Nothing here sends a transaction.
 */

export type AbiProfile = 'arc-reference' | 'spec-draft'

export const PROFILE_NOTES: Record<AbiProfile, string> = {
  'arc-reference': 'Signatures as listed for the Arc Testnet reference deployment: setProvider(jobId, provider), fund(jobId, optParams).',
  'spec-draft': 'Signatures from the current ERC-8183 draft text: setProvider(jobId, provider, optParams), fund(jobId, expectedBudget, optParams).',
}

const u = (name: string) => ({ name, type: 'uint256' as const })
const addr = (name: string) => ({ name, type: 'address' as const })
const bytes32 = (name: string) => ({ name, type: 'bytes32' as const })
const bytesP = (name: string) => ({ name, type: 'bytes' as const })

const jobComponents = {
  withIdAndHook: [u('id'), addr('client'), addr('provider'), addr('evaluator'), { name: 'description', type: 'string' as const }, u('budget'), u('expiredAt'), { name: 'status', type: 'uint8' as const }, addr('hook')],
  withHookNoId: [addr('client'), addr('provider'), addr('evaluator'), { name: 'description', type: 'string' as const }, u('budget'), u('expiredAt'), { name: 'status', type: 'uint8' as const }, addr('hook')],
  noHookNoId: [addr('client'), addr('provider'), addr('evaluator'), { name: 'description', type: 'string' as const }, u('budget'), u('expiredAt'), { name: 'status', type: 'uint8' as const }],
}

export const LAYOUT_LABELS: Record<keyof typeof jobComponents, string> = {
  withIdAndHook: 'struct Job { id, client, provider, evaluator, description, budget, expiredAt, status, hook }',
  withHookNoId: 'struct Job { client, provider, evaluator, description, budget, expiredAt, status, hook }',
  noHookNoId: 'struct Job { client, provider, evaluator, description, budget, expiredAt, status }',
}

const getJobAbi = (layout: keyof typeof jobComponents): Abi => [
  { type: 'function', name: 'getJob', stateMutability: 'view', inputs: [u('jobId')], outputs: [{ name: 'job', type: 'tuple', components: jobComponents[layout] }] },
]

const writeAbi = (profile: AbiProfile): Abi => [
  profile === 'spec-draft'
    ? { type: 'function', name: 'setProvider', stateMutability: 'nonpayable', inputs: [u('jobId'), addr('provider'), bytesP('optParams')], outputs: [] }
    : { type: 'function', name: 'setProvider', stateMutability: 'nonpayable', inputs: [u('jobId'), addr('provider')], outputs: [] },
  { type: 'function', name: 'setBudget', stateMutability: 'nonpayable', inputs: [u('jobId'), u('amount'), bytesP('optParams')], outputs: [] },
  profile === 'spec-draft'
    ? { type: 'function', name: 'fund', stateMutability: 'nonpayable', inputs: [u('jobId'), u('expectedBudget'), bytesP('optParams')], outputs: [] }
    : { type: 'function', name: 'fund', stateMutability: 'nonpayable', inputs: [u('jobId'), bytesP('optParams')], outputs: [] },
  { type: 'function', name: 'submit', stateMutability: 'nonpayable', inputs: [u('jobId'), bytes32('deliverable'), bytesP('optParams')], outputs: [] },
  { type: 'function', name: 'complete', stateMutability: 'nonpayable', inputs: [u('jobId'), bytes32('reason'), bytesP('optParams')], outputs: [] },
  { type: 'function', name: 'reject', stateMutability: 'nonpayable', inputs: [u('jobId'), bytes32('reason'), bytesP('optParams')], outputs: [] },
  { type: 'function', name: 'claimRefund', stateMutability: 'nonpayable', inputs: [u('jobId')], outputs: [] },
]

const idx = (name: string, type: 'uint256' | 'address') => ({ name, type, indexed: true })
const plain = (name: string, type: 'uint256' | 'address' | 'bytes32') => ({ name, type, indexed: false })

/** Both known JobCreated shapes are decoded; they have different topic0 values. */
export const EVENTS_ABI = [
  { type: 'event', name: 'JobCreated', inputs: [idx('jobId', 'uint256'), idx('client', 'address'), idx('provider', 'address'), plain('evaluator', 'address'), plain('expiredAt', 'uint256'), plain('hook', 'address')] },
  { type: 'event', name: 'JobCreated', inputs: [idx('jobId', 'uint256'), idx('client', 'address'), idx('provider', 'address'), plain('evaluator', 'address'), plain('expiredAt', 'uint256')] },
  { type: 'event', name: 'ProviderSet', inputs: [idx('jobId', 'uint256'), idx('provider', 'address')] },
  { type: 'event', name: 'BudgetSet', inputs: [idx('jobId', 'uint256'), plain('amount', 'uint256')] },
  { type: 'event', name: 'JobFunded', inputs: [idx('jobId', 'uint256'), idx('client', 'address'), plain('amount', 'uint256')] },
  { type: 'event', name: 'JobSubmitted', inputs: [idx('jobId', 'uint256'), idx('provider', 'address'), plain('deliverable', 'bytes32')] },
  { type: 'event', name: 'JobCompleted', inputs: [idx('jobId', 'uint256'), idx('evaluator', 'address'), plain('reason', 'bytes32')] },
  { type: 'event', name: 'JobRejected', inputs: [idx('jobId', 'uint256'), idx('rejector', 'address'), plain('reason', 'bytes32')] },
  { type: 'event', name: 'JobExpired', inputs: [idx('jobId', 'uint256')] },
  { type: 'event', name: 'PaymentReleased', inputs: [idx('jobId', 'uint256'), idx('provider', 'address'), plain('amount', 'uint256')] },
  { type: 'event', name: 'Refunded', inputs: [idx('jobId', 'uint256'), idx('client', 'address'), plain('amount', 'uint256')] },
  { type: 'event', name: 'EvaluatorFeePaid', inputs: [idx('jobId', 'uint256'), idx('evaluator', 'address'), plain('amount', 'uint256')] },
] as const satisfies Abi

/** Custom errors seen in the verified Arc Testnet reference implementation. Used only to name a revert. */
const ERRORS_ABI = ['InvalidJob', 'WrongStatus', 'Unauthorized', 'ZeroAddress', 'ExpiryTooShort', 'ZeroBudget', 'ProviderNotSet', 'FeesTooHigh', 'HookNotWhitelisted', 'ReentrancyGuardReentrantCall'].map((name) => ({
  type: 'error' as const,
  name,
  inputs: [],
})) as unknown as Abi

export function revertData(e: unknown): Hex | undefined {
  let cur: unknown = e
  for (let depth = 0; cur && typeof cur === 'object' && depth < 8; depth++) {
    const d = (cur as { data?: unknown }).data
    if (typeof d === 'string' && /^0x[0-9a-fA-F]{8,}/.test(d)) return d as Hex
    if (d && typeof d === 'object' && typeof (d as { data?: unknown }).data === 'string') return (d as { data: Hex }).data
    cur = (cur as { cause?: unknown }).cause
  }
  return undefined
}

export function describeRevert(e: unknown): string {
  const data = revertData(e)
  if (data) {
    try {
      const dec = decodeErrorResult({ abi: ERRORS_ABI, data })
      return `reverted with ${dec.errorName}()`
    } catch {
      return `reverted with unrecognized data ${data.slice(0, 10)}…`
    }
  }
  return shortError(e)
}

/** Retry transient RPC failures (rate limits, timeouts) a couple of times with a growing pause. */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 3, baseDelayMs = 600): Promise<T> {
  let last: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn()
    } catch (e) {
      last = e
      const transient = /limit|rate|429|timeout|timed out|temporar|fetch failed|network/i.test(shortError(e))
      if (!transient || i === attempts - 1) break
      await new Promise((r) => setTimeout(r, baseDelayMs * (i + 1)))
    }
  }
  throw last
}

export function makeClient(rpcUrl: string): PublicClient {
  return createPublicClient({ transport: http(rpcUrl, { timeout: 15_000, retryCount: 1 }) })
}

export interface OnchainJob {
  job: JobSnapshot & { description: string }
  layout: keyof typeof jobComponents
  layoutLabel: string
  blockNumber: bigint
  blockTimestamp: number
}

type Decoded = { id?: bigint; client: Address; provider: Address; evaluator: Address; description: string; budget: bigint; expiredAt: bigint; status: number; hook?: Address }

export async function fetchJob(client: PublicClient, contract: Address, jobId: bigint): Promise<OnchainJob> {
  const code = await withRetry(() => client.getCode({ address: contract }))
  if (!code || code === '0x') throw new Error('No contract code at this address on the selected network.')
  const block = await withRetry(() => client.getBlock({ blockTag: 'latest' }))
  const errors: string[] = []
  let emptyRecord = false
  for (const layout of Object.keys(jobComponents) as Array<keyof typeof jobComponents>) {
    const abi = getJobAbi(layout)
    let data: Hex | undefined
    try {
      const res = await withRetry(() => client.call({ to: contract, data: encodeFunctionData({ abi, functionName: 'getJob', args: [jobId] }) }))
      data = res.data
    } catch (e) {
      throw new Error(`getJob(${jobId}) reverted or is unavailable: ${shortError(e)}`)
    }
    if (!data || data === '0x') throw new Error('getJob returned no data: this contract may not expose getJob(uint256).')
    try {
      const d = decodeFunctionResult({ abi, functionName: 'getJob', data }) as Decoded
      if (d.client === ZERO_ADDRESS && d.status === 0) emptyRecord = true
      if (d.status > 5 || d.client === ZERO_ADDRESS) {
        errors.push(`${layout}: decoded values are not plausible (status ${d.status}, client ${d.client})`)
        continue
      }
      const job = {
        id: jobId.toString(),
        client: d.client,
        provider: d.provider,
        evaluator: d.evaluator,
        state: JOB_STATES[d.status],
        budget: d.budget.toString(),
        createdAt: 0,
        expiredAt: Number(d.expiredAt),
        hook: d.hook ?? ZERO_ADDRESS,
        description: d.description,
      }
      return { job, layout, layoutLabel: LAYOUT_LABELS[layout], blockNumber: block.number, blockTimestamp: Number(block.timestamp) }
    } catch (e) {
      errors.push(`${layout}: ${shortError(e)}`)
    }
  }
  if (emptyRecord) throw new Error(`Job ${jobId} does not exist on this contract (getJob returned an empty record).`)
  throw new Error(`Job ${jobId} was not found or its getJob layout is not recognized. Tried: ${errors.join(' | ')}`)
}

export interface JobEvent {
  name: string
  args: Record<string, unknown>
  blockNumber: bigint
  txHash: Hex
  logIndex: number
  timestamp?: number
}

export interface EventScan {
  events: JobEvent[]
  fromBlock: bigint
  toBlock: bigint
  unrecognized: number
  warnings: string[]
}

/**
 * Scan recent blocks for events of one job (jobId is the first indexed topic of every ERC-8183 event).
 * Starts from head minus `lookback`, never from block 0, and halves the chunk size when the RPC rejects a range.
 */
export async function fetchJobEvents(
  client: PublicClient,
  contract: Address,
  jobId: bigint,
  opts: { lookback: bigint; chunk?: bigint; onProgress?: (done: bigint, total: bigint) => void },
): Promise<EventScan> {
  const head = await withRetry(() => client.getBlockNumber())
  const from = head > opts.lookback ? head - opts.lookback : 0n
  let chunk = opts.chunk ?? 5_000n
  const topic = pad(toHex(jobId), { size: 32 })
  const events: JobEvent[] = []
  const warnings: string[] = []
  let unrecognized = 0
  let cursor = from
  let retried = 0
  while (cursor <= head) {
    const end = cursor + chunk - 1n > head ? head : cursor + chunk - 1n
    try {
      const logs = (await client.request({
        method: 'eth_getLogs',
        params: [{ address: contract, fromBlock: toHex(cursor), toBlock: toHex(end), topics: [null, topic] }],
      })) as Array<{ topics: Hex[]; data: Hex; blockNumber: Hex; transactionHash: Hex; logIndex: Hex }>
      for (const log of logs) {
        try {
          const dec = decodeEventLog({ abi: EVENTS_ABI, data: log.data, topics: log.topics as [Hex, ...Hex[]] })
          events.push({ name: dec.eventName, args: (dec.args ?? {}), blockNumber: BigInt(log.blockNumber), txHash: log.transactionHash, logIndex: Number(BigInt(log.logIndex)) })
        } catch {
          unrecognized += 1
        }
      }
      cursor = end + 1n
      retried = 0
      opts.onProgress?.(cursor - from, head - from + 1n)
    } catch (e) {
      const rangeTooLarge = /range too large|too large|block range|too many blocks/i.test(shortError(e))
      if (rangeTooLarge && chunk > 500n) {
        // The node says the range itself is the problem: shrink at once instead of waiting.
        chunk = chunk / 2n
        retried = 0
        warnings.push(`Range rejected as too large; trying ${chunk}-block ranges.`)
      } else if (retried === 0) {
        // Anything else may be a rate limit: pause once and retry the same range before shrinking it.
        retried = 1
        warnings.push(`RPC refused blocks ${cursor}-${end} (${shortError(e)}); retrying after a pause.`)
        await new Promise((r) => setTimeout(r, 700))
      } else if (chunk > 500n) {
        chunk = chunk / 2n
        retried = 0
        warnings.push(`Retry failed; trying ${chunk}-block ranges.`)
      } else {
        warnings.push(`Stopped scanning at block ${cursor}: ${shortError(e)}`)
        break
      }
    }
  }
  // Attach block timestamps (bounded).
  const blocks = [...new Set(events.map((e) => e.blockNumber))].slice(0, 25)
  await Promise.all(
    blocks.map(async (bn) => {
      try {
        const b = await client.getBlock({ blockNumber: bn })
        for (const ev of events) if (ev.blockNumber === bn) ev.timestamp = Number(b.timestamp)
      } catch {
        /* timestamp is optional */
      }
    }),
  )
  events.sort((a, b) => (a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1))
  return { events, fromBlock: from, toBlock: head, unrecognized, warnings }
}

export interface ProbeRequest {
  action: Action
  from: Address
  jobId: bigint
  profile: AbiProfile
  provider?: Address
  amount?: bigint
  expectedBudget?: bigint
}

export interface ProbeResult {
  outcome: 'success' | 'revert' | 'unavailable'
  message: string
}

/** Simulate one call with eth_call. No transaction is sent and no state changes. */
export async function probeAction(client: PublicClient, contract: Address, req: ProbeRequest): Promise<ProbeResult> {
  const abi = writeAbi(req.profile)
  const reason = ('0x' + '00'.repeat(32)) as Hex
  const id = req.jobId
  let args: unknown[]
  switch (req.action) {
    case 'setProvider':
      args = req.profile === 'spec-draft' ? [id, req.provider ?? ZERO_ADDRESS, '0x'] : [id, req.provider ?? ZERO_ADDRESS]
      break
    case 'setBudget':
      args = [id, req.amount ?? 0n, '0x']
      break
    case 'fund':
      args = req.profile === 'spec-draft' ? [id, req.expectedBudget ?? 0n, '0x'] : [id, '0x']
      break
    case 'submit':
      args = [id, reason, '0x']
      break
    case 'complete':
    case 'reject':
      args = [id, reason, '0x']
      break
    case 'claimRefund':
      args = [id]
      break
  }
  try {
    const data = encodeFunctionData({ abi, functionName: req.action, args })
    await withRetry(() => client.call({ account: req.from, to: contract, data }))
    return { outcome: 'success', message: 'eth_call succeeded: this call would not revert against the current chain state.' }
  } catch (e) {
    // Only a genuine EVM revert is a contract answer. Rate limits, timeouts and transport errors say nothing about the contract.
    const reverted = revertData(e) !== undefined || /revert/i.test(shortError(e))
    if (!reverted) return { outcome: 'unavailable', message: `RPC error, not a contract result: ${shortError(e)}` }
    return { outcome: 'revert', message: describeRevert(e) }
  }
}

export function shortError(e: unknown): string {
  if (e && typeof e === 'object') {
    const o = e as { shortMessage?: string; message?: string }
    return (o.shortMessage ?? o.message ?? 'Unknown error').split('\n')[0].slice(0, 300)
  }
  return typeof e === 'string' ? e : 'Unknown error'
}

/** Placeholder used as a caller that holds no role on any job. It is NOT a real user. */
export const STRANGER_ADDRESS: Address = '0x000000000000000000000000000000000000dEaD'

/** ERC-1967 implementation slot: keccak256("eip1967.proxy.implementation") - 1. */
export const EIP1967_IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc' as const

/**
 * Implementations whose behaviour ArcPilot's conformance matrix was actually checked against, keyed by lowercase address.
 * An upgradeable proxy can point somewhere else tomorrow, so the matrix is only evidence about the code listed here.
 */
export const VERIFIED_IMPLEMENTATIONS: Record<string, string> = {
  '0xa316fd02827242d537f84730f8a37d0ba5fd351a': 'AgenticCommerce implementation behind the Arc Testnet reference proxy. Source verified on the Arc Testnet explorer; checked on a local fork on 2026-12-25 and with live transactions on 2026-12-27.',
}

export interface DeploymentInfo {
  /** Where the proxy points, when the contract is an ERC-1967 proxy. */
  implementation?: Address
  isProxy: boolean
  /** Size in bytes of the code that actually runs (the implementation for a proxy). */
  codeBytes: number
  /** Which fund(...) selector the running code contains. */
  fund: 'two-argument' | 'three-argument' | 'both' | 'none'
  /** ABI profile implied by the fund selector. Undefined when it cannot be told. */
  detectedProfile?: AbiProfile
  /** True when the running code is an implementation the conformance matrix was checked against. */
  recognized: boolean
  note: string
}

const FUND_TWO = toFunctionSelector('fund(uint256,bytes)').slice(2)
const FUND_THREE = toFunctionSelector('fund(uint256,uint256,bytes)').slice(2)

/** Reads the proxy slot and the running code (read-only) to say which code answers for this address and which ABI it exposes. */
export async function inspectDeployment(client: PublicClient, contract: Address): Promise<DeploymentInfo> {
  const slot = await withRetry(() => client.getStorageAt({ address: contract, slot: EIP1967_IMPL_SLOT }))
  const raw = slot && /^0x[0-9a-fA-F]{64}$/.test(slot) ? `0x${slot.slice(26)}` : ''
  const isProxy = raw !== '' && !/^0x0{40}$/.test(raw)
  const implementation = isProxy ? (raw as Address) : undefined
  const code = (await withRetry(() => client.getCode({ address: implementation ?? contract }))) ?? '0x'
  const hex = code.toLowerCase().slice(2)
  const two = hex.includes(FUND_TWO.toLowerCase())
  const three = hex.includes(FUND_THREE.toLowerCase())
  const fund: DeploymentInfo['fund'] = two && three ? 'both' : two ? 'two-argument' : three ? 'three-argument' : 'none'
  const detectedProfile: AbiProfile | undefined = fund === 'two-argument' ? 'arc-reference' : fund === 'three-argument' ? 'spec-draft' : undefined
  const recognized = !!implementation && implementation.toLowerCase() in VERIFIED_IMPLEMENTATIONS
  const note = recognized
    ? VERIFIED_IMPLEMENTATIONS[implementation.toLowerCase()]
    : isProxy
      ? 'This proxy points to an implementation the conformance matrix was not checked against. Its behaviour may differ from the matrix.'
      : 'This address is not an ERC-1967 proxy, so there is no implementation to compare. The conformance matrix was not checked against this code.'
  return { implementation, isProxy, codeBytes: hex.length / 2, fund, detectedProfile, recognized, note }
}
