/**
 * Fee-split and funded-reject checks on a LOCAL anvil fork of Arc Testnet.
 *
 * Both fees are 0 on the live deployment, so a fee split cannot be observed there. On the fork the script impersonates the
 * contract's admin (a public address; impersonation exists only inside the local fork), sets non-zero fees, and runs real
 * funded jobs with the real reference bytecode and the balances the three QA wallets hold on testnet. Nothing is sent to Arc
 * Testnet and no key is used.
 *
 *   anvil --fork-url https://rpc.testnet.arc.io --port 8545 --chain-id 5042002 --base-fee 0 --gas-price 0 --silent &
 *   bun run scripts/qa/fork-fees.ts
 *
 * Token stand-in: anvil cannot execute Arc's native-USDC precompile, so a transfer through the real token reverts on a plain fork.
 * The script therefore installs a standard 6-decimal ERC-20 (contracts/test/MockUSDC.sol, built with forge) at a synthetic address
 * and points the escrow's paymentToken storage slot at it, on the fork only. What is verified is the reference escrow's fee
 * arithmetic and settlement code with a standard ERC-20. It does NOT verify Arc's USDC token behaviour.
 *
 * Output: docs/qa/fork-fees-results.json. --gas-price 0 keeps gas out of the USDC balances (Arc pays gas in USDC).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createPublicClient, createTestClient, createWalletClient, decodeEventLog, encodeFunctionData, http, pad, type Abi, type Hex } from 'viem'
import { describeRevert, EVENTS_ABI } from '../../src/chain/erc8183'
import type { Address } from '../../src/engine/types'

const RPC = process.env.FORK_RPC ?? 'http://127.0.0.1:8545'
const CONTRACT = '0x0747EEf0706327138c69792bF28Cd525089e4583' as Address
/** Stand-in payment token (see header). The real Arc USDC is a native-token precompile that anvil cannot execute. */
const USDC = '0x000000000000000000000000000000000000fee5' as Address
const ZERO = '0x0000000000000000000000000000000000000000' as Address
const ADMIN = '0xcBe5B97a069be3E4B5398663790731fb76aB620D' as Address // holds ADMIN_ROLE and is the platform treasury on testnet
const W = {
  client: '0x7fe12d8ad95b02666e181B1DEEcE933a05097115' as Address,
  provider: '0xec42ccE58d797ea700255f365274CAEC417B1c5B' as Address,
  evaluator: '0x55DE1D1fFB96dF7bC1A83fe8118D54792b94e16d' as Address,
}
const PLATFORM_BP = 200n // 2%
const EVAL_BP = 100n // 1%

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
  { type: 'function', name: 'setPlatformFee', stateMutability: 'nonpayable', inputs: [{ name: 'feeBP', type: 'uint256' }, { name: 'treasury', type: 'address' }], outputs: [] },
  { type: 'function', name: 'setEvaluatorFee', stateMutability: 'nonpayable', inputs: [{ name: 'feeBP', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'platformTreasury', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
] as const satisfies Abi

const erc20 = [
  { type: 'function', name: 'approve', stateMutability: 'nonpayable', inputs: [{ name: 's', type: 'address' }, { name: 'a', type: 'uint256' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] },
] as const satisfies Abi
const encodeLoose = encodeFunctionData as (p: { abi: Abi; functionName: string; args: unknown[] }) => Hex
const transport = http(RPC)
const pub = createPublicClient({ transport })
const test = createTestClient({ mode: 'anvil', transport })
const wallet = createWalletClient({ transport })

const results: Array<{ id: string; title: string; pass: boolean; expected: string; observed: string }> = []
const check = (id: string, title: string, expected: bigint | string, observed: bigint | string) => {
  const pass = String(expected) === String(observed)
  results.push({ id, title, pass, expected: String(expected), observed: String(observed) })
  console.log(pass ? 'PASS' : 'FAIL', id, title, 'expected', String(expected), 'observed', String(observed))
}
const bal = async (a: Address) => pub.readContract({ address: USDC, abi: erc20, functionName: 'balanceOf', args: [a] })
const snap = async () => ({ client: await bal(W.client), provider: await bal(W.provider), evaluator: await bal(W.evaluator), admin: await bal(ADMIN), contract: await bal(CONTRACT) })

async function send(from: Address, fn: string, args: unknown[], to: Address = CONTRACT, useAbi: Abi = abi) {
  const data = encodeLoose({ abi: useAbi, functionName: fn, args })
  try { await pub.call({ account: from, to, data }) } catch (e) { if (process.env.DEBUG) console.log('  revert', fn, describeRevert(e)); return { ok: false, err: describeRevert(e), events: [] as string[] } }
  const hash = await wallet.sendTransaction({ account: from, to, data, chain: null })
  const r = await pub.waitForTransactionReceipt({ hash })
  const events: string[] = []
  for (const l of r.logs) {
    if (l.address.toLowerCase() !== CONTRACT.toLowerCase()) continue
    try { events.push(String(decodeEventLog({ abi: EVENTS_ABI, data: l.data, topics: l.topics, strict: false }).eventName)) } catch { /* not a known event */ }
  }
  return { ok: r.status === 'success', err: r.status === 'success' ? '' : 'reverted', events, logs: r.logs }
}

async function newJob(budget: bigint, ttl = 3 * 24 * 3600) {
  const now = (await pub.getBlock()).timestamp
  const created = await send(W.client, 'createJob', [W.provider, W.evaluator, now + BigInt(ttl), 'ArcPilot fork fee check', ZERO])
  const id = BigInt(await pub.readContract({ address: CONTRACT, abi, functionName: 'jobCounter' }))
  if (!created.ok) throw new Error('createJob failed ' + created.err)
  await send(W.provider, 'setBudget', [id, budget, '0x'])
  await send(W.client, 'approve', [CONTRACT, budget], USDC, erc20)
  return id
}

async function main() {
  if ((await pub.getChainId()) !== 5042002) throw new Error('not an Arc Testnet fork')
  for (const a of [ADMIN, ...Object.values(W)]) await test.impersonateAccount({ address: a })
  await test.setBalance({ address: ADMIN, value: 10n ** 18n })

  // Install the stand-in token and point the escrow at it (slot 0 holds paymentToken in the reference implementation).
  const mock = JSON.parse(readFileSync('contracts/out/MockUSDC.sol/MockUSDC.json', 'utf8')) as { deployedBytecode: { object: Hex } }
  await test.setCode({ address: USDC, bytecode: mock.deployedBytecode.object })
  await test.setStorageAt({ address: CONTRACT, index: 0, value: pad(USDC) })
  const mintAbi = [{ type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [] }] as const satisfies Abi
  await send(W.client, 'mint', [W.client, 100_000_000n], USDC, mintAbi)
  const token = await pub.readContract({ address: CONTRACT, abi: [{ type: 'function', name: 'paymentToken', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] }] as const, functionName: 'paymentToken' })
  check('F00', 'the escrow now pays in the stand-in token', USDC.toLowerCase(), token.toLowerCase())

  // Set non-zero fees as the admin. This exists only on the local fork.
  await send(ADMIN, 'setPlatformFee', [PLATFORM_BP, ADMIN])
  await send(ADMIN, 'setEvaluatorFee', [EVAL_BP])
  check('F0', 'platform and evaluator fees are set on the fork', `${PLATFORM_BP}/${EVAL_BP}`, `${await pub.readContract({ address: CONTRACT, abi, functionName: 'platformFeeBP' })}/${await pub.readContract({ address: CONTRACT, abi, functionName: 'evaluatorFeeBP' })}`)

  // A. completion with fees
  const B = 1_000_000n
  const a1 = await newJob(B)
  await send(W.client, 'fund', [a1, '0x'])
  await send(W.provider, 'submit', [a1, ('0x' + 'ab'.repeat(32)), '0x'])
  const before = await snap()
  const done = await send(W.evaluator, 'complete', [a1, ('0x' + 'cd'.repeat(32)), '0x'])
  const after = await snap()
  const platformFee = (B * PLATFORM_BP) / 10000n
  const evalFee = (B * EVAL_BP) / 10000n
  check('F1', 'complete succeeds with fees on', 'true', String(done.ok))
  check('F2', 'treasury receives the platform fee', platformFee, after.admin - before.admin)
  check('F3', 'evaluator receives the evaluator fee', evalFee, after.evaluator - before.evaluator)
  check('F4', 'provider receives the budget minus both fees', B - platformFee - evalFee, after.provider - before.provider)
  check('F5', 'escrow is empty again', 0n, before.contract - after.contract - B)
  check('F6', 'events include PaymentReleased and EvaluatorFeePaid', 'true', String(done.events.includes('PaymentReleased') && done.events.includes('EvaluatorFeePaid')))

  // B. rounding: payouts always add up to the budget, nothing is lost or created
  for (const budget of [1n, 99n, 100n, 101n, 12_345n]) {
    const id = await newJob(budget)
    await send(W.client, 'fund', [id, '0x'])
    await send(W.provider, 'submit', [id, ('0x' + '11'.repeat(32)), '0x'])
    const b = await snap()
    const r = await send(W.evaluator, 'complete', [id, ('0x' + '22'.repeat(32)), '0x'])
    const a = await snap()
    const paid = (a.provider - b.provider) + (a.admin - b.admin) + (a.evaluator - b.evaluator)
    check(`R${budget}`, `budget ${budget}: provider + treasury + evaluator payouts equal the budget`, budget, r.ok ? paid : 'complete reverted')
  }

  // C. funded reject with a real budget: the client gets everything back
  const c1 = await newJob(B)
  await send(W.client, 'fund', [c1, '0x'])
  const cb = await snap()
  const rej = await send(W.evaluator, 'reject', [c1, ('0x' + 'ee'.repeat(32)), '0x'])
  const ca = await snap()
  check('J1', 'evaluator can reject a Funded job', 'true', String(rej.ok))
  check('J2', 'client is refunded the full budget on reject, and no fee is taken', B, ca.client - cb.client)
  check('J3', 'treasury and evaluator receive nothing on reject', 0n, (ca.admin - cb.admin) + (ca.evaluator - cb.evaluator))

  // D. refund after expiry with fees on
  const d1 = await newJob(B, 400)
  await send(W.client, 'fund', [d1, '0x'])
  const db = await snap()
  await test.increaseTime({ seconds: 500 })
  await test.mine({ blocks: 1 })
  const ref = await send(W.provider, 'claimRefund', [d1])
  const da = await snap()
  check('X1', 'anyone can claim the refund after expiry', 'true', String(ref.ok))
  check('X2', 'client is refunded the full budget on expiry, and no fee is taken', B, da.client - db.client)

  const out = { fork: RPC, contract: CONTRACT, fees: { platformBP: String(PLATFORM_BP), evaluatorBP: String(EVAL_BP) }, passed: results.filter((r) => r.pass).length, total: results.length, results }
  writeFileSync('docs/qa/fork-fees-results.json', JSON.stringify(out, null, 2))
  console.log(`DONE ${out.passed}/${out.total}`)
}
main().catch((e) => { console.error('FAILED:', e instanceof Error ? e.message : e); process.exit(1) })
