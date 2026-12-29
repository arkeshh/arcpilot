/**
 * LIVE Arc Testnet lifecycle test against the Arc reference ERC-8183 contract.
 *
 * Sends REAL testnet transactions (testnet USDC only, 0.01 USDC per job) from three throwaway wallets whose keys live in
 * a private file outside the repository (KEYS_FILE). Keys are never printed or written to any output file.
 * Read-only abuse checks use eth_call and send no transaction.
 *
 *   KEYS_FILE=/tmp/arcpilot-live/keys.json bun run scripts/qa/testnet-live.ts
 *
 * Output: docs/qa/testnet-live-results.json (addresses and transaction hashes only).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createPublicClient, decodeEventLog, defineChain, encodeFunctionData, http, type Abi, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { describeRevert, EVENTS_ABI, withRetry } from '../../src/chain/erc8183'
import { attachSignature, bindEvidenceToJob, buildEvidence, evaluate, evidenceSigningMessage, getTemplate, JOB_STATES, sha256Hex, VALID_REPORT, verifyEvidenceSignature } from '../../src/engine'
import type { Address } from '../../src/engine'
import { buildTxExplorerUrl } from '../../src/onchain-facts'

const RPC = 'https://rpc.testnet.arc.io'
const CHAIN_ID = 5042002
const CONTRACT = '0x0747EEf0706327138c69792bF28Cd525089e4583' as Address
const USDC = '0x3600000000000000000000000000000000000000' as Address
const ZERO = '0x0000000000000000000000000000000000000000' as Address
const BUDGET = 10_000n // 0.01 USDC (6 decimals)
const HOUR = 3600

const u = (name: string) => ({ name, type: 'uint256' as const })
const abi = [
  { type: 'function', name: 'createJob', stateMutability: 'nonpayable', inputs: [{ name: 'provider', type: 'address' }, { name: 'evaluator', type: 'address' }, u('expiredAt'), { name: 'description', type: 'string' }, { name: 'hook', type: 'address' }], outputs: [u('')] },
  { type: 'function', name: 'setProvider', stateMutability: 'nonpayable', inputs: [u('jobId'), { name: 'provider', type: 'address' }], outputs: [] },
  { type: 'function', name: 'setBudget', stateMutability: 'nonpayable', inputs: [u('jobId'), u('amount'), { name: 'optParams', type: 'bytes' }], outputs: [] },
  { type: 'function', name: 'fund', stateMutability: 'nonpayable', inputs: [u('jobId'), { name: 'optParams', type: 'bytes' }], outputs: [] },
  { type: 'function', name: 'submit', stateMutability: 'nonpayable', inputs: [u('jobId'), { name: 'deliverable', type: 'bytes32' }, { name: 'optParams', type: 'bytes' }], outputs: [] },
  { type: 'function', name: 'complete', stateMutability: 'nonpayable', inputs: [u('jobId'), { name: 'reason', type: 'bytes32' }, { name: 'optParams', type: 'bytes' }], outputs: [] },
  { type: 'function', name: 'reject', stateMutability: 'nonpayable', inputs: [u('jobId'), { name: 'reason', type: 'bytes32' }, { name: 'optParams', type: 'bytes' }], outputs: [] },
  { type: 'function', name: 'claimRefund', stateMutability: 'nonpayable', inputs: [u('jobId')], outputs: [] },
  { type: 'function', name: 'jobCounter', stateMutability: 'view', inputs: [], outputs: [u('')] },
  { type: 'function', name: 'platformFeeBP', stateMutability: 'view', inputs: [], outputs: [u('')] },
  { type: 'function', name: 'evaluatorFeeBP', stateMutability: 'view', inputs: [], outputs: [u('')] },
  { type: 'function', name: 'getJob', stateMutability: 'view', inputs: [u('jobId')], outputs: [{ name: 'job', type: 'tuple', components: [u('id'), { name: 'client', type: 'address' }, { name: 'provider', type: 'address' }, { name: 'evaluator', type: 'address' }, { name: 'description', type: 'string' }, u('budget'), u('expiredAt'), { name: 'status', type: 'uint8' }, { name: 'hook', type: 'address' }] }] },
] as const satisfies Abi

const erc20 = [
  { type: 'function', name: 'approve', stateMutability: 'nonpayable', inputs: [{ name: 's', type: 'address' }, { name: 'a', type: 'uint256' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] },
] as const satisfies Abi

const encodeLoose = encodeFunctionData as (p: { abi: Abi; functionName: string; args: unknown[] }) => Hex
const chain = defineChain({ id: CHAIN_ID, name: 'Arc Testnet', nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } })
const transport = http(RPC, { retryCount: 6, retryDelay: 800 })
const pub = createPublicClient({ chain, transport })

const keys = JSON.parse(readFileSync(process.env.KEYS_FILE ?? '/tmp/arcpilot-live/keys.json', 'utf8')) as Record<string, Hex>
const ROLES = ['client', 'provider', 'evaluator'] as const
type RoleName = (typeof ROLES)[number]
const acct = Object.fromEntries(ROLES.map((r) => [r, privateKeyToAccount(keys[r])])) as Record<RoleName, ReturnType<typeof privateKeyToAccount>>
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

interface Step { n: number; label: string; role: string; fn: string; kind: 'tx' | 'eth_call'; outcome: string; txHash?: string; explorer?: string; block?: string; gasUsed?: string; events?: string[]; note?: string }
const steps: Step[] = []
const checks: Array<{ id: string; title: string; pass: boolean; detail: string }> = []
const check = (id: string, title: string, pass: boolean, detail: string) => { checks.push({ id, title, pass, detail }); console.log(pass ? 'PASS' : 'FAIL', id, title, '-', detail) }
const allEvents: Array<{ name: string; args: Record<string, unknown> }> = []

async function simulate(role: RoleName | 'stranger', fn: string, args: unknown[]): Promise<{ ok: boolean; err: string }> {
  const from = role === 'stranger' ? ('0x000000000000000000000000000000000000dEaD' as Address) : acct[role].address
  try { await withRetry(() => pub.call({ account: from, to: CONTRACT, data: encodeLoose({ abi, functionName: fn, args }) })); return { ok: true, err: '' } } catch (e) { return { ok: false, err: describeRevert(e) } }
}

async function send(role: RoleName, label: string, fn: string, args: unknown[], to: Address = CONTRACT, useAbi: Abi = abi): Promise<{ ok: boolean; err: string; logs: Array<{ name: string; args: Record<string, unknown> }>; block?: bigint }> {
  const data = encodeLoose({ abi: useAbi, functionName: fn, args })
  try { await withRetry(() => pub.call({ account: acct[role].address, to, data })) } catch (e) {
    const err = describeRevert(e)
    steps.push({ n: steps.length + 1, label, role, fn, kind: 'tx', outcome: `not sent, simulation reverted: ${err}` })
    return { ok: false, err, logs: [] }
  }
  const { createWalletClient } = await import('viem')
  const wallet = createWalletClient({ account: acct[role], chain, transport })
  const hash = await withRetry(() => wallet.sendTransaction({ to, data }))
  const r = await withRetry(() => pub.waitForTransactionReceipt({ hash, timeout: 120_000 }))
  const logs: Array<{ name: string; args: Record<string, unknown> }> = []
  for (const l of r.logs) {
    if (l.address.toLowerCase() !== CONTRACT.toLowerCase()) continue
    try { const d = decodeEventLog({ abi: EVENTS_ABI, data: l.data, topics: l.topics, strict: false }); logs.push({ name: String(d.eventName), args: (d.args ?? {}) }) } catch { /* unknown event */ }
  }
  allEvents.push(...logs)
  steps.push({ n: steps.length + 1, label, role, fn, kind: 'tx', outcome: r.status, txHash: hash, explorer: buildTxExplorerUrl(CHAIN_ID, hash), block: r.blockNumber.toString(), gasUsed: r.gasUsed.toString(), events: logs.map((l) => l.name) })
  console.log(`tx ${steps.length} ${label}: ${r.status} (${hash})`)
  await sleep(500)
  return { ok: r.status === 'success', err: r.status === 'success' ? '' : 'tx reverted', logs, block: r.blockNumber }
}

async function expectRevert(label: string, role: RoleName | 'stranger', fn: string, args: unknown[], id: string) {
  const r = await simulate(role, fn, args)
  steps.push({ n: steps.length + 1, label, role, fn, kind: 'eth_call', outcome: r.ok ? 'WOULD SUCCEED' : `reverts: ${r.err}`, note: 'eth_call only, no transaction sent' })
  check(id, label, !r.ok, r.ok ? 'call would have succeeded' : r.err)
}

const bal = async (a: Address) => (await withRetry(() => pub.readContract({ address: USDC, abi: erc20, functionName: 'balanceOf', args: [a] }))).toString()
const snapshot = async () => ({ client: await bal(acct.client.address), provider: await bal(acct.provider.address), evaluator: await bal(acct.evaluator.address), contract: await bal(CONTRACT) })
const stateOf = async (id: bigint) => { const j = await withRetry(() => pub.readContract({ address: CONTRACT, abi, functionName: 'getJob', args: [id] })); return { state: JOB_STATES[Number((j as { status: number }).status)], job: j as unknown as { client: string; provider: string; evaluator: string; budget: bigint; expiredAt: bigint; status: number } } }

async function createJob(expiredAt: bigint, description: string) {
  const r = await send('client', `createJob: ${description}`, 'createJob', [acct.provider.address, acct.evaluator.address, expiredAt, description, ZERO])
  const created = r.logs.find((l) => l.name === 'JobCreated')
  if (!r.ok || !created) throw new Error('createJob failed: ' + r.err)
  return BigInt(String(created.args.jobId))
}

async function main() {
  const chainId = await pub.getChainId()
  if (chainId !== CHAIN_ID) throw new Error(`Unexpected chain id ${chainId}`)
  const startBlock = await pub.getBlock()
  const now = startBlock.timestamp
  const before = await snapshot()
  console.log('start balances (USDC atomic units)', before)

  // ---------- Job 1: completion path ----------
  const expiry1 = now + BigInt(3 * 24 * HOUR)
  const j1 = await createJob(expiry1, 'ArcPilot live test 1: completion')
  check('J1-create', 'createJob returned a job id and JobCreated', true, `job ${j1}`)
  check('J1-state-open', 'new job is Open', (await stateOf(j1)).state === 'Open', 'Open')
  await expectRevert('setBudget by the client is rejected (reference: provider only)', 'client', 'setBudget', [j1, BUDGET, '0x'], 'J1-setBudget-client')
  check('J1-setBudget', 'provider sets the budget', (await send('provider', 'setBudget 0.01 USDC (provider)', 'setBudget', [j1, BUDGET, '0x'])).ok, 'ok')
  check('J1-approve', 'client approves the contract to pull 0.01 USDC', (await send('client', 'approve USDC', 'approve', [CONTRACT, BUDGET], USDC, erc20)).ok, 'ok')
  await expectRevert('submit before funding is rejected (budget is not zero)', 'provider', 'submit', [j1, ('0x' + '11'.repeat(32)), '0x'], 'J1-submit-unfunded')
  check('J1-fund', 'client funds the job', (await send('client', 'fund', 'fund', [j1, '0x'])).ok, 'ok')
  const afterFund = await snapshot()
  check('J1-escrow', 'escrow holds the budget after funding', BigInt(afterFund.contract) - BigInt(before.contract) === BUDGET, `contract balance +${BigInt(afterFund.contract) - BigInt(before.contract)}`)

  const deliverable = VALID_REPORT
  const deliverableHash = await sha256Hex(deliverable)
  const subRes = await send('provider', 'submit deliverable hash (sha256 of the report)', 'submit', [j1, ('0x' + deliverableHash), '0x'])
  check('J1-submit', 'provider submits the deliverable commitment', subRes.ok, 'ok')
  const submittedAt = Number((await pub.getBlock({ blockNumber: subRes.block })).timestamp)

  await expectRevert('complete by the provider is rejected', 'provider', 'complete', [j1, ('0x' + '22'.repeat(32)), '0x'], 'J1-complete-provider')
  await expectRevert('complete by the client is rejected', 'client', 'complete', [j1, ('0x' + '22'.repeat(32)), '0x'], 'J1-complete-client')
  await expectRevert('complete by an unrelated address is rejected', 'stranger', 'complete', [j1, ('0x' + '22'.repeat(32)), '0x'], 'J1-complete-stranger')

  // ArcPilot evaluates the deliverable and produces an evidence bundle; its suggested reason is recorded on-chain.
  const template = getTemplate('api-research-report')
  if (!template) throw new Error('template missing')
  const evaluation = await evaluate(template.build(), { rawDeliverable: deliverable, declaredHash: deliverableHash, submittedAt, evaluatedAt: Math.floor(Date.now() / 1000), jobExpiredAt: Number(expiry1) })
  const bundle0 = await buildEvidence({ evaluation, jobId: j1.toString(), chainId: CHAIN_ID, contractAddress: CONTRACT, source: 'cli' })
  check('J1-evaluate', 'ArcPilot evaluator verdict is complete', evaluation.verdict === 'complete', evaluation.verdictReason)

  const reason = bundle0.suggestedReason as Hex
  const evalBefore = await snapshot()
  const compRes = await send('evaluator', 'complete with the evidence reason', 'complete', [j1, reason, '0x'])
  check('J1-complete', 'evaluator completes the job', compRes.ok, 'ok')
  const afterComplete = await snapshot()
  const s1 = await stateOf(j1)
  check('J1-final-state', 'final state is Completed', s1.state === 'Completed', s1.state)
  const delta = BigInt(afterComplete.provider) - BigInt(evalBefore.provider)
  check('J1-payout', 'provider received the full budget (fees are 0 on this deployment)', delta === BUDGET, `provider +${delta} (budget ${BUDGET})`)
  check('J1-escrow-empty', 'escrow released', BigInt(afterComplete.contract) === BigInt(before.contract), `contract delta ${BigInt(afterComplete.contract) - BigInt(before.contract)}`)
  const names1 = allEvents.map((e) => e.name)
  check('J1-events', 'JobCreated, BudgetSet, JobFunded, JobSubmitted, JobCompleted and PaymentReleased were emitted', ['JobCreated', 'BudgetSet', 'JobFunded', 'JobSubmitted', 'JobCompleted', 'PaymentReleased'].every((n) => names1.includes(n)), names1.join(', '))

  await expectRevert('second complete is rejected (duplicate settlement)', 'evaluator', 'complete', [j1, reason, '0x'], 'J1-dup-complete')
  await expectRevert('second fund is rejected', 'client', 'fund', [j1, '0x'], 'J1-dup-fund')
  await expectRevert('reject after completion is rejected', 'evaluator', 'reject', [j1, reason, '0x'], 'J1-reject-after')
  await expectRevert('claimRefund on a completed job is rejected', 'client', 'claimRefund', [j1], 'J1-refund-after')

  // Sign the evidence with the evaluator key and compare it with the chain.
  const message = evidenceSigningMessage(bundle0)
  const sig = await acct.evaluator.signMessage({ message })
  const bundle = attachSignature(bundle0, acct.evaluator.address, sig)
  const sigReport = await verifyEvidenceSignature(bundle)
  check('J1-signature', 'evidence signature verifies and the signer is the job evaluator', sigReport.valid && sigReport.signer?.toLowerCase() === s1.job.evaluator.toLowerCase(), sigReport.signer ?? 'none')
  const binding = bindEvidenceToJob(bundle, { chainId: CHAIN_ID, contract: CONTRACT, jobId: j1.toString(), state: s1.state, evaluator: s1.job.evaluator, events: allEvents }, sigReport)
  for (const b of binding) check(`J1-bind-${b.id}`, `evidence vs chain: ${b.label}`, b.status !== 'fail', `${b.status}: ${b.detail}`)
  writeFileSync(`docs/qa/live-evidence-job-${j1}.json`, JSON.stringify(bundle, null, 2))

  // ---------- Job 2: refund path ----------
  const evEnd = (await pub.getBlock()).timestamp
  const expiry2 = evEnd + 420n
  const before2 = await snapshot()
  const j2 = await createJob(expiry2, 'ArcPilot live test 2: refund')
  check('J2-setBudget', 'provider sets the budget', (await send('provider', 'setBudget 0.01 USDC (provider)', 'setBudget', [j2, BUDGET, '0x'])).ok, 'ok')
  check('J2-approve', 'client approves', (await send('client', 'approve USDC', 'approve', [CONTRACT, BUDGET], USDC, erc20)).ok, 'ok')
  check('J2-fund', 'client funds the job', (await send('client', 'fund', 'fund', [j2, '0x'])).ok, 'ok')
  const funded2 = await snapshot()
  check('J2-escrow', 'client paid the budget into escrow', BigInt(before2.client) - BigInt(funded2.client) === BUDGET, `client -${BigInt(before2.client) - BigInt(funded2.client)}`)
  await expectRevert('claimRefund before expiry is rejected', 'client', 'claimRefund', [j2], 'J2-refund-early')
  console.log('waiting for the job to expire (expiredAt', expiry2.toString(), ')')
  for (;;) { const t = (await withRetry(() => pub.getBlock())).timestamp; if (t > expiry2) break; await sleep(15_000) }
  const refundRes = await send('evaluator', 'claimRefund by a third party after expiry', 'claimRefund', [j2])
  check('J2-refund', 'anyone can claim the refund after expiry', refundRes.ok, refundRes.err || 'ok')
  const s2 = await stateOf(j2)
  check('J2-final-state', 'final state is Expired', s2.state === 'Expired', s2.state)
  const after2 = await snapshot()
  check('J2-refund-amount', 'client got the budget back', BigInt(after2.client) === BigInt(before2.client), `client delta ${BigInt(after2.client) - BigInt(before2.client)}`)
  check('J2-events', 'Refunded was emitted', allEvents.some((e) => e.name === 'Refunded'), 'Refunded')
  await expectRevert('second claimRefund is rejected', 'client', 'claimRefund', [j2], 'J2-dup-refund')
  await expectRevert('complete after refund is rejected', 'evaluator', 'complete', [j2, reason, '0x'], 'J2-complete-after')

  const end = await snapshot()
  const out = { chainId: CHAIN_ID, contract: CONTRACT, paymentToken: USDC, startedAtBlock: startBlock.number.toString(), wallets: Object.fromEntries(ROLES.map((r) => [r, acct[r].address])), jobs: { completion: j1.toString(), refund: j2.toString() }, balances: { start: before, afterFundJob1: afterFund, afterCompleteJob1: afterComplete, end }, steps, checks, passed: checks.filter((c) => c.pass).length, total: checks.length }
  writeFileSync('docs/qa/testnet-live-results.json', JSON.stringify(out, null, 2))
  console.log(`DONE ${out.passed}/${out.total} checks passed, ${steps.filter((s) => s.kind === 'tx' && s.txHash).length} transactions sent`)
}

main().catch((e) => { console.error('LIVE RUN FAILED:', e instanceof Error ? e.message : e); process.exit(1) })
