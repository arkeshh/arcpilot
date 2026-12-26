/**
 * Reproducible ERC-8183 conformance run against a LOCAL anvil fork of Arc Testnet.
 *
 * It executes the real bytecode of the Arc Testnet reference contract on a local fork, using impersonated synthetic
 * accounts and a zero budget (no token balances are needed). It sends NOTHING to Arc Testnet and uses no real keys or funds.
 *
 *   anvil --fork-url https://rpc.testnet.arc.io --port 8545 --chain-id 5042002 --silent &
 *   bun run scripts/qa/fork-conformance.ts
 *
 * Output: docs/qa/fork-results.json (or docs/qa/fork-results-reference-profile.json with MODEL_PROFILE=arc-reference)
 */
import { writeFileSync } from 'node:fs'
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  decodeEventLog,
  encodeFunctionData,
  http,
  keccak256,
  parseEther,
  toBytes,
  type Abi,
  type Hex,
} from 'viem'
import { describeRevert, EVENTS_ABI, revertData } from '../../src/chain/erc8183'
import { applyAction } from '../../src/engine/jobMachine'
import type { Action, Address, JobSnapshot, MachineOptions, Role } from '../../src/engine/types'
import { JOB_STATES } from '../../src/engine/types'

const RPC = process.env.FORK_RPC ?? 'http://127.0.0.1:8545'
const CONTRACT = '0x0747EEf0706327138c69792bF28Cd525089e4583' as Address
const ZERO = '0x0000000000000000000000000000000000000000' as Address
const ACC = {
  client: '0x00000000000000000000000000000000000c1001' as Address,
  provider: '0x00000000000000000000000000000000000c2002' as Address,
  evaluator: '0x00000000000000000000000000000000000c3003' as Address,
  stranger: '0x00000000000000000000000000000000000c4004' as Address,
}
const ROLE_OF = (a: Address): Role => (Object.entries(ACC).find(([, v]) => v === a)?.[0] ?? 'stranger') as Role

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

/** encodeFunctionData with a runtime function name (the typed overload cannot express this). */
const encodeLoose = encodeFunctionData as (p: { abi: Abi; functionName: string; args: unknown[] }) => Hex

/** MODEL_PROFILE=arc-reference compares the reference-implementation profile instead of the draft model. */
const MODEL_OPTIONS: MachineOptions = process.env.MODEL_PROFILE === 'arc-reference' ? { strictExpiry: false, profile: 'arc-reference' } : { strictExpiry: false }

const OUT_FILE = process.env.MODEL_PROFILE === 'arc-reference' ? 'docs/qa/fork-results-reference-profile.json' : 'docs/qa/fork-results.json'

const transport = http(RPC)
const pub = createPublicClient({ transport })
const test = createTestClient({ mode: 'anvil', transport })
const wallet = createWalletClient({ transport })

interface Result {
  id: string
  group: string
  diff: number | null
  title: string
  draftRequirement: string
  referenceBehaviour: string
  observed: string
  referenceAsDocumented: boolean
  matchesDraft: boolean | null
  modelAgrees: boolean | null
  detail?: string
}
const results: Result[] = []

type Outcome = { ok: true; events: string[]; txHash: Hex } | { ok: false; error: string }

async function job(id: bigint): Promise<JobSnapshot & { description: string }> {
  const j = await pub.readContract({ address: CONTRACT, abi, functionName: 'getJob', args: [id] })
  return {
    id: id.toString(), client: j.client, provider: j.provider, evaluator: j.evaluator, state: JOB_STATES[j.status], budget: j.budget.toString(),
    createdAt: 0, expiredAt: Number(j.expiredAt), hook: j.hook, description: j.description,
  }
}
const now = async () => Number((await pub.getBlock()).timestamp)

async function send(from: Address, functionName: string, args: unknown[]): Promise<Outcome> {
  try {
    // Simulate first so a revert is reported by its custom error name.
    const data = encodeLoose({ abi, functionName, args })
    await pub.call({ account: from, to: CONTRACT, data })
    const hash = await wallet.sendTransaction({ account: from, to: CONTRACT, data, chain: null })
    const rc = await pub.waitForTransactionReceipt({ hash })
    if (rc.status !== 'success') return { ok: false, error: 'transaction reverted' }
    const events: string[] = []
    for (const log of rc.logs) {
      try {
        events.push(decodeEventLog({ abi: EVENTS_ABI, data: log.data, topics: log.topics }).eventName)
      } catch {
        /* not an ArcPilot-known event */
      }
    }
    return { ok: true, events, txHash: hash }
  } catch (e) {
    return { ok: false, error: describeRevert(e) }
  }
}

const REASON = ('0x' + '11'.repeat(32)) as Hex

/** Execute one action on the fork and compare with the ArcPilot model (permissive expiry, as the reference behaves). */
async function act(id: bigint, action: Action, from: Address, extra: { amount?: bigint; provider?: Address } = {}) {
  const before = await job(id)
  const t = await now()
  const model = applyAction(before, action, ROLE_OF(from), t, { provider: extra.provider, amount: extra.amount?.toString() }, MODEL_OPTIONS)
  const args: unknown[] =
    action === 'setProvider' ? [id, extra.provider] : action === 'setBudget' ? [id, extra.amount ?? 0n, '0x'] : action === 'fund' ? [id, '0x']
    : action === 'submit' || action === 'complete' || action === 'reject' ? [id, REASON, '0x'] : [id]
  const out = await send(from, action, args)
  const after = await job(id)
  return { out, before, after, modelOk: model.ok, modelState: model.ok ? model.job.state : before.state }
}

async function newJob(opts: { provider?: Address; secondsToExpiry?: number } = {}): Promise<bigint> {
  const t = await now()
  const counter = await pub.readContract({ address: CONTRACT, abi, functionName: 'jobCounter' })
  const r = await send(ACC.client, 'createJob', [opts.provider ?? ACC.provider, ACC.evaluator, BigInt(t + (opts.secondsToExpiry ?? 3600)), 'ArcPilot fork test', ZERO])
  if (!r.ok) throw new Error(`createJob failed: ${r.error}`)
  return counter + 1n
}

async function warp(seconds: number) {
  await test.increaseTime({ seconds })
  await test.mine({ blocks: 1 })
}

function record(r: Omit<Result, 'modelAgrees'> & { modelAgrees?: boolean | null }) {
  results.push({ modelAgrees: null, ...r })
  const flag = r.referenceAsDocumented ? 'PASS' : 'FAIL'
  console.log(`[${flag}] ${r.id} ${r.title}: ${r.observed}`)
}

const outcomeText = (o: Outcome) => (o.ok ? `succeeded (${o.events.join(', ')})` : o.error)

async function rawCall(data: Hex) {
  try {
    await pub.call({ to: CONTRACT, data, account: ACC.client })
    return { reverted: false, data: '0x' as string }
  } catch (e) {
    return { reverted: true, data: revertData(e) ?? '0x' }
  }
}

async function main() {
  const chainId = await pub.getChainId()
  if (chainId !== 5042002) throw new Error(`fork chain id is ${chainId}`)
  for (const a of Object.values(ACC)) {
    await test.impersonateAccount({ address: a })
    await test.setBalance({ address: a, value: parseEther('100') })
  }

  // D1: fund signature. fund(uint256,bytes) exists; fund(uint256,uint256,bytes) does not.
  {
    const ref = await rawCall(encodeFunctionData({ abi, functionName: 'fund', args: [999_999_999n, '0x'] }))
    const draftSel = keccak256(toBytes('fund(uint256,uint256,bytes)')).slice(0, 10)
    const draftData = (draftSel + '00'.repeat(32 * 4)) as Hex
    const draft = await rawCall(draftData)
    record({ id: 'D1', group: 'differences', diff: 1, title: 'fund signature', draftRequirement: 'fund(jobId, expectedBudget, optParams); revert if job.budget != expectedBudget', referenceBehaviour: 'fund(jobId, optParams) only', observed: `fund(uint256,bytes) on a missing job reverts with data ${ref.data.slice(0, 10)} (a contract error, so the function exists); fund(uint256,uint256,bytes) reverts with ${draft.data === '0x' ? 'no data (selector not found)' : draft.data.slice(0, 10)}`, referenceAsDocumented: ref.reverted && ref.data.length > 2 && draft.reverted && draft.data === '0x', matchesDraft: false })
  }

  // D2: setProvider signature.
  {
    const ref = await rawCall(encodeFunctionData({ abi, functionName: 'setProvider', args: [999_999_999n, ACC.provider] }))
    const draftSel = keccak256(toBytes('setProvider(uint256,address,bytes)')).slice(0, 10)
    const draft = await rawCall((draftSel + '00'.repeat(32 * 4)) as Hex)
    record({ id: 'D2', group: 'differences', diff: 2, title: 'setProvider signature', draftRequirement: 'setProvider(jobId, provider, optParams?) with hook forwarding', referenceBehaviour: 'setProvider(jobId, provider); no optParams, no hook call', observed: `2-arg form reverts with ${ref.data.slice(0, 10)} (exists); 3-arg form reverts with ${draft.data === '0x' ? 'no data (selector not found)' : draft.data.slice(0, 10)}`, referenceAsDocumented: ref.reverted && ref.data.length > 2 && draft.reverted && draft.data === '0x', matchesDraft: false })
  }

  // D3: setBudget caller.
  {
    const id = await newJob()
    const byClient = await act(id, 'setBudget', ACC.client, { amount: 0n })
    const byProvider = await act(id, 'setBudget', ACC.provider, { amount: 0n })
    record({ id: 'D3', group: 'differences', diff: 3, title: 'who may call setBudget', draftRequirement: 'Called by client or provider', referenceBehaviour: 'provider only', observed: `client: ${outcomeText(byClient.out)}; provider: ${outcomeText(byProvider.out)}`, referenceAsDocumented: !byClient.out.ok && byClient.out.error.includes('Unauthorized') && byProvider.out.ok, matchesDraft: false, modelAgrees: byClient.modelOk === byClient.out.ok, detail: `model (draft text) predicted client ok=${byClient.modelOk}` })
  }

  // D4: zero budget.
  {
    const id = await newJob()
    const fundZero = await act(id, 'fund', ACC.client)
    const id2 = await newJob()
    const submitOpen = await act(id2, 'submit', ACC.provider)
    record({ id: 'D4', group: 'differences', diff: 4, title: 'zero budget', draftRequirement: 'fund SHALL revert if budget is zero; submit only from Funded', referenceBehaviour: 'fund accepts zero; submit allowed from Open when budget is zero', observed: `fund with budget 0: ${outcomeText(fundZero.out)} (state ${fundZero.after.state}); submit from Open: ${outcomeText(submitOpen.out)} (state ${submitOpen.after.state})`, referenceAsDocumented: fundZero.out.ok && fundZero.after.state === 'Funded' && submitOpen.out.ok && submitOpen.after.state === 'Submitted', matchesDraft: false, modelAgrees: fundZero.modelOk === fundZero.out.ok && submitOpen.modelOk === submitOpen.out.ok, detail: `model predicted fund ok=${fundZero.modelOk}, submit ok=${submitOpen.modelOk}` })
  }

  // D5: behaviour after expiredAt.
  {
    const a = await newJob({ secondsToExpiry: 600 })
    await act(a, 'fund', ACC.client)
    await act(a, 'submit', ACC.provider)
    const b = await newJob({ secondsToExpiry: 600 })
    await act(b, 'fund', ACC.client)
    const c = await newJob({ secondsToExpiry: 600 })
    const early = await act(b, 'claimRefund', ACC.stranger)
    await warp(700)
    const completeLate = await act(a, 'complete', ACC.evaluator)
    const submitLate = await act(b, 'submit', ACC.provider)
    const fundLate = await act(c, 'fund', ACC.client)
    const d = await newJob({ secondsToExpiry: 600 })
    await act(d, 'fund', ACC.client)
    await warp(700)
    const refund = await act(d, 'claimRefund', ACC.stranger)
    record({ id: 'D5', group: 'differences', diff: 5, title: 'behaviour after expiredAt', draftRequirement: 'Silent on submit/complete/reject after expiry; anyone may claimRefund after expiry', referenceBehaviour: 'No expiry check on submit/complete/reject; fund reverts at expiry; claimRefund open to anyone after expiry', observed: `claimRefund before expiry: ${outcomeText(early.out)}; complete after expiry: ${outcomeText(completeLate.out)} (state ${completeLate.after.state}); submit after expiry: ${outcomeText(submitLate.out)} (state ${submitLate.after.state}); fund after expiry: ${outcomeText(fundLate.out)}; claimRefund by stranger after expiry: ${outcomeText(refund.out)} (state ${refund.after.state})`, referenceAsDocumented: !early.out.ok && completeLate.out.ok && completeLate.after.state === 'Completed' && submitLate.out.ok && !fundLate.out.ok && refund.out.ok && refund.after.state === 'Expired', matchesDraft: null, modelAgrees: completeLate.modelOk === completeLate.out.ok && submitLate.modelOk === submitLate.out.ok, detail: 'Compared with the model in permissive-expiry mode. Strict mode intentionally differs.' })
  }

  // D6: unknown job id.
  {
    const j = await pub.readContract({ address: CONTRACT, abi, functionName: 'getJob', args: [999_999_999n] })
    const w = await send(ACC.evaluator, 'complete', [999_999_999n, REASON, '0x'])
    record({ id: 'D6', group: 'differences', diff: 6, title: 'unknown job id', draftRequirement: 'Not specified', referenceBehaviour: 'getJob returns a zeroed struct; writes revert InvalidJob', observed: `getJob client=${j.client} id=${j.id}; complete: ${outcomeText(w)}`, referenceAsDocumented: j.client === ZERO && j.id === 0n && !w.ok && w.error.includes('InvalidJob'), matchesDraft: null })
  }

  // D7: fees.
  {
    const p = await pub.readContract({ address: CONTRACT, abi, functionName: 'platformFeeBP' })
    const e = await pub.readContract({ address: CONTRACT, abi, functionName: 'evaluatorFeeBP' })
    const id = await newJob()
    await act(id, 'fund', ACC.client)
    await act(id, 'submit', ACC.provider)
    const done = await act(id, 'complete', ACC.evaluator)
    record({ id: 'D7', group: 'differences', diff: 7, title: 'platform and evaluator fees', draftRequirement: 'Optional platform fee on completion', referenceBehaviour: 'platformFeeBP and evaluatorFeeBP; EvaluatorFeePaid event when the evaluator fee is non-zero', observed: `platformFeeBP=${p}, evaluatorFeeBP=${e}; zero-budget complete: ${outcomeText(done.out)}`, referenceAsDocumented: done.out.ok && !(done.out.ok && done.out.events.includes('EvaluatorFeePaid')), matchesDraft: null, detail: 'PARTIAL: fee payout needs a funded token balance, which this zero-budget fork test cannot exercise. Fee maths is not modelled by ArcPilot.' })
  }

  // D8: JobCreated shape.
  {
    const t = await now()
    const hash = await wallet.writeContract({ address: CONTRACT, abi, functionName: 'createJob', args: [ACC.provider, ACC.evaluator, BigInt(t + 3600), 'shape', ZERO], account: ACC.client, chain: null })
    const rc = await pub.waitForTransactionReceipt({ hash })
    const withHook = keccak256(toBytes('JobCreated(uint256,address,address,address,uint256,address)'))
    const withoutHook = keccak256(toBytes('JobCreated(uint256,address,address,address,uint256)'))
    const topic0 = rc.logs.find((l) => l.address.toLowerCase() === CONTRACT.toLowerCase())?.topics[0]
    record({ id: 'D8', group: 'differences', diff: 8, title: 'JobCreated event shape', draftRequirement: 'JobCreated(jobId, client, provider, evaluator, expiredAt)', referenceBehaviour: 'JobCreated(jobId, client, provider, evaluator, expiredAt, hook)', observed: `emitted topic0 ${topic0}; with-hook hash ${withHook}; without-hook hash ${withoutHook}`, referenceAsDocumented: topic0 === withHook && topic0 !== withoutHook, matchesDraft: false })
  }

  // Lifecycle and authorization on the fork.
  {
    const id = await newJob()
    const steps: Array<[Action, Address]> = [['fund', ACC.client], ['submit', ACC.provider], ['complete', ACC.evaluator]]
    const log: string[] = []
    let allOk = true
    let modelAll = true
    for (const [a, who] of steps) {
      const r = await act(id, a, who)
      log.push(`${a}:${r.out.ok ? 'ok' : r.out.error}->${r.after.state}`)
      allOk &&= r.out.ok
      modelAll &&= r.modelOk
    }
    record({ id: 'L1', group: 'lifecycle', diff: null, title: 'Open to Completed (authorized)', draftRequirement: 'client funds, provider submits, evaluator completes', referenceBehaviour: 'as specified', observed: log.join(' | '), referenceAsDocumented: allOk, matchesDraft: true, modelAgrees: modelAll, detail: modelAll ? undefined : 'The model rejects fund on a zero budget (draft rule); the reference accepts it (see D4). This test uses a zero budget because the fork has no token balances.' })
  }
  {
    const id = await newJob()
    await act(id, 'fund', ACC.client)
    const rej = await act(id, 'reject', ACC.evaluator)
    record({ id: 'L2', group: 'lifecycle', diff: null, title: 'Funded to Rejected by evaluator', draftRequirement: 'evaluator may reject while Funded', referenceBehaviour: 'as specified', observed: `${outcomeText(rej.out)} -> ${rej.after.state}`, referenceAsDocumented: rej.out.ok && rej.after.state === 'Rejected', matchesDraft: true, modelAgrees: rej.modelOk === rej.out.ok })
    const id2 = await newJob()
    const rej2 = await act(id2, 'reject', ACC.client)
    record({ id: 'L3', group: 'lifecycle', diff: null, title: 'Open to Rejected by client', draftRequirement: 'client may reject while Open', referenceBehaviour: 'as specified', observed: `${outcomeText(rej2.out)} -> ${rej2.after.state}`, referenceAsDocumented: rej2.out.ok && rej2.after.state === 'Rejected', matchesDraft: true, modelAgrees: rej2.modelOk === rej2.out.ok })
  }
  {
    const id = await newJob()
    await act(id, 'fund', ACC.client)
    const checks = [
      await act(id, 'submit', ACC.stranger),
      await act(id, 'submit', ACC.client),
      await act(id, 'complete', ACC.evaluator),
      await act(id, 'reject', ACC.stranger),
      await act(id, 'reject', ACC.client),
    ]
    const names = ['stranger submit', 'client submit', 'complete while Funded', 'stranger reject', 'client reject while Funded']
    const allReverted = checks.every((c) => !c.out.ok)
    const stateUnchanged = checks.every((c) => c.after.state === 'Funded')
    record({ id: 'S1', group: 'authorization', diff: null, title: 'Unauthorized and invalid-state calls revert', draftRequirement: 'role and state checks', referenceBehaviour: 'as specified', observed: checks.map((c, i) => `${names[i]}: ${c.out.ok ? 'SUCCEEDED' : c.out.error}`).join(' | '), referenceAsDocumented: allReverted && stateUnchanged, matchesDraft: true, modelAgrees: checks.every((c) => c.modelOk === c.out.ok) })
  }
  {
    const id = await newJob()
    await act(id, 'fund', ACC.client)
    await act(id, 'submit', ACC.provider)
    await act(id, 'complete', ACC.evaluator)
    const again = [await act(id, 'complete', ACC.evaluator), await act(id, 'fund', ACC.client), await act(id, 'reject', ACC.evaluator), await act(id, 'claimRefund', ACC.stranger), await act(id, 'submit', ACC.provider)]
    record({ id: 'S2', group: 'duplicate-settlement', diff: null, title: 'Replay and duplicate settlement after Completed', draftRequirement: 'terminal states are final', referenceBehaviour: 'as specified', observed: again.map((c, i) => `${['complete again', 'fund', 'reject', 'claimRefund', 'submit'][i]}: ${c.out.ok ? 'SUCCEEDED' : c.out.error}`).join(' | '), referenceAsDocumented: again.every((c) => !c.out.ok && c.after.state === 'Completed'), matchesDraft: true, modelAgrees: again.every((c) => c.modelOk === c.out.ok) })
  }
  {
    const id = await newJob({ secondsToExpiry: 600 })
    await act(id, 'fund', ACC.client)
    await warp(700)
    await act(id, 'claimRefund', ACC.stranger)
    const again = await act(id, 'claimRefund', ACC.stranger)
    record({ id: 'S3', group: 'duplicate-settlement', diff: null, title: 'claimRefund twice', draftRequirement: 'refund only once', referenceBehaviour: 'second call reverts', observed: outcomeText(again.out), referenceAsDocumented: !again.out.ok && again.after.state === 'Expired', matchesDraft: true, modelAgrees: again.modelOk === again.out.ok })
  }
  {
    const t = await now()
    const short = await send(ACC.client, 'createJob', [ACC.provider, ACC.evaluator, BigInt(t + 60), 'x', ZERO])
    const noEval = await send(ACC.client, 'createJob', [ACC.provider, ZERO, BigInt(t + 3600), 'x', ZERO])
    const badHook = await send(ACC.client, 'createJob', [ACC.provider, ACC.evaluator, BigInt(t + 3600), 'x', ACC.stranger])
    record({ id: 'S4', group: 'input-validation', diff: null, title: 'createJob input validation', draftRequirement: 'evaluator must not be zero; expiry must be in the future', referenceBehaviour: 'also requires >5 minutes and a whitelisted hook', observed: `expiry in 60s: ${outcomeText(short)}; zero evaluator: ${outcomeText(noEval)}; unlisted hook: ${outcomeText(badHook)}`, referenceAsDocumented: !short.ok && !noEval.ok && !badHook.ok, matchesDraft: true })
  }

  writeFileSync(OUT_FILE, JSON.stringify({ generatedAt: new Date().toISOString(), environment: 'local anvil fork of Arc Testnet (no testnet transactions)', contract: CONTRACT, results }, null, 2))
  const failed = results.filter((r) => !r.referenceAsDocumented)
  console.log(`\n${results.length - failed.length}/${results.length} behaviours match the documentation`)
  process.exit(failed.length ? 1 : 0)
}

main().catch((e: unknown) => {
  console.error(e)
  process.exit(2)
})
