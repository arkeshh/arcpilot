import { useSyncExternalStore } from 'react'
import { encodeFunctionData, isAddress } from 'viem'
import { fetchJob, fetchJobEvents, inspectDeployment, makeClient, shortError, type DeploymentInfo, type EventScan, type OnchainJob } from '@/chain/erc8183'
import { rpcFor } from '@/chain/rpc'
import { getChain } from '@/onchain-facts'
import { actions, getState } from '@/store/store'

/**
 * Shared, non-persistent lookup session so the Job Inspector and the Conformance tester work on the same job.
 * Everything here is read-only: it uses eth_getCode, eth_call, eth_getLogs and eth_getBlockByNumber only.
 */
export const ARC_TESTNET_ID = 5042002
/** Arc Testnet reference proxy listed in Arc's ERC-8183 tutorial. Offered as a suggestion, never assumed correct. */
export const ARC_REFERENCE_CONTRACT = '0x0747EEf0706327138c69792bF28Cd525089e4583'

export interface LookupForm {
  chainId: number | 'custom'
  customRpc: string
  contract: string
  jobId: string
  lookback: string
}

export interface LookupSession {
  form: LookupForm
  status: 'idle' | 'loading' | 'error' | 'done'
  progress: string
  error?: string
  job?: OnchainJob
  scan?: EventScan
  rpcUrl?: string
  chainId?: number
  paymentToken?: string
  /** Which code answers at the contract address and which ABI it exposes (read-only). */
  deployment?: DeploymentInfo
  /** The contract and job ID that produced `job`, kept apart from the editable form so later edits cannot mislabel the result. */
  looked?: { contract: string; jobId: string }
}

let session: LookupSession = {
  form: { chainId: ARC_TESTNET_ID, customRpc: '', contract: '', jobId: '', lookback: String(getState().settings.eventLookback) },
  status: 'idle',
  progress: '',
}
const listeners = new Set<() => void>()
const set = (patch: Partial<LookupSession>) => {
  session = { ...session, ...patch }
  listeners.forEach((l) => l())
}

export const getSession = () => session
export function useSession(): LookupSession {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => session,
  )
}

export const setForm = (patch: Partial<LookupForm>) => set({ form: { ...session.form, ...patch } })

export function resolveRpc(form: LookupForm): { url?: string; error?: string } {
  if (form.chainId === 'custom') {
    try {
      const u = new URL(form.customRpc)
      return u.protocol === 'https:' || u.protocol === 'http:' ? { url: form.customRpc } : { error: 'RPC URL must start with http(s)://' }
    } catch {
      return { error: 'Enter a valid RPC URL.' }
    }
  }
  const url = rpcFor(form.chainId)
  return url ? { url } : { error: 'No RPC URL is registered for this network.' }
}

export async function runLookup() {
  const { form } = session
  if (!isAddress(form.contract)) return set({ status: 'error', error: 'Enter a valid 0x contract address.', job: undefined, scan: undefined })
  if (!/^\d+$/.test(form.jobId.trim())) return set({ status: 'error', error: 'Job ID must be a non-negative integer.', job: undefined, scan: undefined })
  const rpc = resolveRpc(form)
  if (!rpc.url) return set({ status: 'error', error: rpc.error, job: undefined, scan: undefined })

  set({ status: 'loading', progress: 'Connecting to RPC…', error: undefined, job: undefined, scan: undefined, looked: undefined, deployment: undefined })
  try {
    const client = makeClient(rpc.url)
    const chainId = await client.getChainId()
    if (form.chainId !== 'custom' && chainId !== form.chainId) throw new Error(`The RPC reports chain ID ${chainId}, but ${getChain(form.chainId)?.name ?? 'the selected network'} is ${form.chainId}.`)
    const contract = form.contract
    const jobId = BigInt(form.jobId.trim())
    set({ progress: 'Reading job state…' })
    const job = await fetchJob(client, contract, jobId)
    let paymentToken: string | undefined
    try {
      const data = encodeFunctionData({ abi: [{ type: 'function', name: 'paymentToken', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] }], functionName: 'paymentToken' })
      const r = await client.call({ to: contract, data })
      if (r.data && r.data.length >= 66) paymentToken = '0x' + r.data.slice(26, 66)
    } catch {
      /* paymentToken() is optional */
    }
    let deployment: DeploymentInfo | undefined
    try {
      deployment = await inspectDeployment(client, contract)
    } catch {
      /* the deployment check is informational; the job itself was read */
    }
    set({ job, chainId, rpcUrl: rpc.url, paymentToken, deployment, progress: 'Scanning recent blocks for events…' })
    const lookback = BigInt(/^\d+$/.test(form.lookback) ? form.lookback : '50000')
    const scan = await fetchJobEvents(client, contract, jobId, {
      lookback,
      onProgress: (done, total) => set({ progress: `Scanned ${done} of ${total} blocks…` }),
    })
    set({ scan, status: 'done', progress: '', looked: { contract, jobId: jobId.toString() } })
    actions.addInspection({ chainId, contract: form.contract, jobId: form.jobId.trim(), state: job.job.state, client: job.job.client, provider: job.job.provider, evaluator: job.job.evaluator })
  } catch (e) {
    set({ status: 'error', error: shortError(e), progress: '' })
  }
}
