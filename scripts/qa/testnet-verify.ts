/**
 * Read-only verification of the Arc Testnet ERC-8183 reference deployment. No transactions, no keys.
 *   bun run scripts/qa/testnet-verify.ts   ->  docs/qa/testnet-read-results.json
 */
import { writeFileSync } from 'node:fs'
import { createPublicClient, http, keccak256, toFunctionSelector } from 'viem'
import { fetchJob, fetchJobEvents } from '../../src/chain/erc8183'
import { getChain } from '../../src/onchain-facts'

const chain = getChain(5042002)
if (!chain) throw new Error('Arc Testnet is missing from onchain facts')
const RPC = chain.rpcUrls[0]
const PROXY = '0x0747EEf0706327138c69792bF28Cd525089e4583' as const
const IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc'
const client = createPublicClient({ transport: http(RPC, { timeout: 20_000, retryCount: 2 }) })

interface Check { id: string; title: string; status: 'PASS' | 'FAIL' | 'INFO'; evidence: string }
const checks: Check[] = []
const add = (id: string, title: string, status: Check['status'], evidence: string) => {
  checks.push({ id, title, status, evidence })
  console.log(`[${status}] ${id} ${title}: ${evidence}`)
}

const SIGS = ['createJob(address,address,uint256,string,address)', 'setProvider(uint256,address)', 'setBudget(uint256,uint256,bytes)', 'fund(uint256,bytes)', 'submit(uint256,bytes32,bytes)', 'complete(uint256,bytes32,bytes)', 'reject(uint256,bytes32,bytes)', 'claimRefund(uint256)', 'getJob(uint256)', 'jobCounter()', 'paymentToken()']
const NOT_PRESENT = ['fund(uint256,uint256,bytes)', 'setProvider(uint256,address,bytes)']

async function main() {
  const id = await client.getChainId()
  add('T1', 'Chain ID', id === 5042002 ? 'PASS' : 'FAIL', `eth_chainId = ${id}, registry expects 5042002 (${chain!.name}), RPC ${RPC}`)
  const head = await client.getBlockNumber()
  add('T2', 'RPC reachable', 'PASS', `head block ${head}`)

  const proxyCode = await client.getCode({ address: PROXY })
  add('T3', 'Proxy has bytecode', proxyCode && proxyCode !== '0x' ? 'PASS' : 'FAIL', `${((proxyCode?.length ?? 2) - 2) / 2} bytes, codehash ${keccak256((proxyCode ?? '0x'))}`)

  const slot = await client.getStorageAt({ address: PROXY, slot: IMPL_SLOT })
  const impl = ('0x' + (slot ?? '0x').slice(-40)) as `0x${string}`
  const implCode = await client.getCode({ address: impl })
  add('T4', 'EIP-1967 implementation has bytecode', implCode && implCode !== '0x' ? 'PASS' : 'FAIL', `implementation ${impl}, ${((implCode?.length ?? 2) - 2) / 2} bytes, codehash ${keccak256((implCode ?? '0x'))}`)

  try {
    const r = await fetch(`${chain!.explorerBase}/api/v2/smart-contracts/${impl}`)
    const j = (await r.json()) as { name?: string; is_verified?: boolean; compiler_version?: string }
    add('T5', 'Implementation verified on explorer', j.is_verified ? 'PASS' : 'FAIL', `name ${j.name}, compiler ${j.compiler_version}, verified ${j.is_verified}`)
  } catch (e) {
    add('T5', 'Implementation verified on explorer', 'INFO', `explorer API unavailable: ${e instanceof Error ? e.message : 'error'}`)
  }

  const body = (implCode ?? '0x').toLowerCase()
  const missing = SIGS.filter((s) => !body.includes(toFunctionSelector(s).slice(2)))
  add('T6', 'ABI: expected selectors present in implementation bytecode', missing.length === 0 ? 'PASS' : 'FAIL', missing.length === 0 ? `${SIGS.length} selectors found` : `missing: ${missing.join(', ')}`)
  const unexpected = NOT_PRESENT.filter((s) => body.includes(toFunctionSelector(s).slice(2)))
  add('T7', 'ABI: draft-only signatures are absent', unexpected.length === 0 ? 'PASS' : 'FAIL', unexpected.length === 0 ? NOT_PRESENT.join(', ') + ' not found' : `unexpectedly present: ${unexpected.join(', ')}`)

  const counterHex = await client.call({ to: PROXY, data: toFunctionSelector('jobCounter()') })
  const counter = BigInt(counterHex.data ?? '0x0')
  add('T8', 'jobCounter readable', counter > 0n ? 'PASS' : 'FAIL', `jobCounter = ${counter}`)

  // Sample recent jobs: decode, then check that terminal states have their event.
  const need: Record<string, string> = { Funded: 'JobFunded', Submitted: 'JobSubmitted', Completed: 'JobCompleted', Rejected: 'JobRejected', Expired: 'JobExpired' }
  const states: Record<string, number> = {}
  let verified = 0
  let inconsistent = 0
  const notes: string[] = []
  for (let n = 0n; n < 12n && counter - n > 0n; n++) {
    const jobId = counter - n
    try {
      const j = await fetchJob(client, PROXY, jobId)
      states[j.job.state] = (states[j.job.state] ?? 0) + 1
      const scan = await fetchJobEvents(client, PROXY, jobId, { lookback: 30_000n })
      const names = scan.events.map((e) => e.name)
      if (!names.includes('JobCreated')) continue
      verified++
      const e = need[j.job.state]
      if (e && !names.includes(e)) {
        inconsistent++
        notes.push(`job ${jobId} is ${j.job.state} but no ${e} event`)
      }
    } catch (e) {
      notes.push(`job ${jobId}: ${e instanceof Error ? e.message.slice(0, 80) : 'error'}`)
    }
  }
  add('T9', 'Recent jobs decode and states match events', inconsistent === 0 && verified > 0 ? 'PASS' : 'FAIL', `${verified} jobs with full event history in range, ${inconsistent} inconsistent; states seen ${JSON.stringify(states)}${notes.length ? '; ' + notes.join('; ') : ''}`)

  writeFileSync('docs/qa/testnet-read-results.json', JSON.stringify({ generatedAt: new Date().toISOString(), rpc: RPC, proxy: PROXY, implementation: impl, checks }, null, 2))
  process.exit(checks.some((c) => c.status === 'FAIL') ? 1 : 0)
}

main().catch((e: unknown) => {
  console.error(e)
  process.exit(2)
})
