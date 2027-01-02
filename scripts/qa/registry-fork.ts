/**
 * ArcPilotEvaluatorRegistry on a LOCAL FORK of Arc Testnet. Nothing here is sent to the real testnet: the fork runs in
 * anvil, senders are impersonated, and every transaction exists only on this machine.
 *
 *   anvil --fork-url https://rpc.testnet.arc.io --port 8545 --silent &
 *   bun run scripts/qa/registry-fork.ts
 *
 * It deploys the creation bytecode from the generated artifact, then checks the contract, the bytecode verifier and the
 * registry verifier against it, measures real gas, and exercises the version-count boundary through storage.
 * Output: docs/qa/registry-fork-results.json
 */
import { writeFileSync } from 'node:fs'
import {
  concat, createPublicClient, createTestClient, createWalletClient, decodeErrorResult, decodeEventLog, encodeAbiParameters, encodeFunctionData, getAddress, http,
  keccak256, pad, parseEther, toHex, type Abi, type Address, type Hex,
} from 'viem'
import { REGISTRY_ARTIFACT } from '../../src/chain/registryArtifact'
import { verifyDeployment, type CodeArtifact } from '../../src/chain/bytecode'
import { verifyRegistration, type RegistryClient } from '../../src/chain/registry'
import { canonicalConfigHash, evaluatorSalt } from '../../src/engine/canonical'
import { getTemplate } from '../../src/engine'

const RPC = process.env.FORK_RPC ?? 'http://127.0.0.1:8545'
const ABI = REGISTRY_ARTIFACT.abi as unknown as Abi
const ART = REGISTRY_ARTIFACT as unknown as CodeArtifact
const pub = createPublicClient({ transport: http(RPC), pollingInterval: 20 })
const test = createTestClient({ mode: 'anvil', transport: http(RPC) })
const wallet = createWalletClient({ transport: http(RPC) })
const client = pub as unknown as RegistryClient & Parameters<typeof verifyDeployment>[0]['client']

const addr = (n: number) => getAddress(`0x${n.toString(16).padStart(40, '0')}`)
const DEPLOYER = addr(0xde01)
const ALICE = addr(0xa11ce)
const BOB = addr(0xb0b)
const EVE = addr(0xe7e)

interface Result { id: string; title: string; pass: boolean; detail: string }
const results: Result[] = []
const check = (id: string, title: string, pass: boolean, detail: string) => { results.push({ id, title, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${id} ${title}${pass ? '' : `: ${detail}`}`) }
const gas: Record<string, number> = {}

/** Collects every string a viem error carries (message, details, revert data), walking the whole cause chain. */
function errorStrings(e: unknown, out: string[] = [], depth = 0): string[] {
  if (!e || typeof e !== 'object' || depth > 8) return out
  const x = e as { message?: unknown; details?: unknown; shortMessage?: unknown; data?: unknown; cause?: unknown }
  for (const v of [x.message, x.details, x.shortMessage, x.data]) if (typeof v === 'string') out.push(v)
  if (x.data && typeof x.data === 'object') errorStrings(x.data, out, depth + 1)
  return errorStrings(x.cause, out, depth + 1)
}
function revertName(e: unknown): string {
  const text = errorStrings(e).join(' ')
  for (const data of [...new Set(text.match(/0x[0-9a-fA-F]{8,}/g) ?? [])].sort((a, b) => b.length - a.length)) {
    try { return decodeErrorResult({ abi: ABI, data: data as Hex }).errorName } catch { /* not an error payload */ }
  }
  return /revert/i.test(text) ? 'reverted without a known error' : `other: ${(e as Error).message?.slice(0, 80)}`
}

// Every transaction is priced well above the fork's current base fee, so none can sit unmined in the pool, and every sender is funded generously.
let fees: { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } = { maxFeePerGas: 0n, maxPriorityFeePerGas: 0n }
async function fund(a: Address) { await test.setBalance({ address: a, value: parseEther('100000') }); await test.impersonateAccount({ address: a }) }

let registry: Address
/** Polls for the receipt directly: anvil mines instantly, and viem's block-watching wait can miss a block that is already mined. */
async function receipt(hash: Hex) {
  for (let i = 0; i < 3000; i++) {
    const r = await pub.getTransactionReceipt({ hash }).catch(() => null)
    if (r) return r
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error(`no receipt for ${hash} after 60 seconds`)
}
async function call(from: Address, fn: string, args: unknown[], value = 0n): Promise<{ ok: true; gas: number; logs: Array<{ name: string; args: Record<string, unknown> }> } | { ok: false; error: string }> {
  const data = encodeFunctionData({ abi: ABI, functionName: fn, args })
  try { await pub.call({ account: from, to: registry, data, value }) } catch (e) { return { ok: false, error: revertName(e) } }
  const hash = await wallet.sendTransaction({ account: from, to: registry, data, value, chain: null, ...fees })
  const r = await receipt(hash)
  const logs = r.logs.flatMap((l) => { try { const d = decodeEventLog({ abi: ABI, data: l.data, topics: l.topics }); return [{ name: String(d.eventName), args: Object.fromEntries(Object.entries(d.args ?? {})) }] } catch { return [] } })
  return r.status === 'success' ? { ok: true, gas: Number(r.gasUsed), logs } : { ok: false, error: 'transaction reverted' }
}
const read = <T,>(fn: string, args: unknown[]) => pub.readContract({ address: registry, abi: ABI, functionName: fn, args }) as Promise<T>

const idOf = (o: Address, s: Hex) => keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [o, s]))
const h = (n: number) => pad(toHex(n), { size: 32 })

async function deploy(bytecode: string): Promise<{ address: Address; hash: Hex }> {
  const hash = await wallet.sendTransaction({ account: DEPLOYER, data: bytecode as Hex, chain: null, ...fees })
  const r = await receipt(hash)
  if (r.status !== 'success' || !r.contractAddress) throw new Error('deployment failed on the fork')
  return { address: r.contractAddress, hash }
}

async function main() {
  const chainId = await pub.getChainId()
  const baseFee = (await pub.getBlock()).baseFeePerGas ?? 0n
  fees = { maxFeePerGas: baseFee * 4n + 1_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n }
  check('F0', 'The fork reports Arc Testnet (5042002)', chainId === 5042002, `chain id ${chainId}`)
  for (const a of [DEPLOYER, ALICE, BOB, EVE]) await fund(a)

  // ---- deployment and bytecode verification ----
  const dep = await deploy(ART.bytecode)
  registry = dep.address
  const v = await verifyDeployment({ client, chainId, address: registry, artifact: ART, txHash: dep.hash, skipExplorer: true })
  check('F1', 'Deployed bytecode verifies exactly (code, metadata, creation tx)', v.verdict === 'exact' && v.checks.filter((c) => c.status === 'fail').length === 0, JSON.stringify(v.checks.filter((c) => c.status !== 'pass')))
  check('F2', 'Creation check: tx input equals the artifact and the receipt names the address', ['creation-status', 'creation-to', 'creation-input', 'creation-address'].every((id) => v.checks.find((c) => c.id === id)?.status === 'pass'), JSON.stringify(v.checks.filter((c) => c.id.startsWith('creation'))))

  // The runtime code is the tail of the creation bytecode (no constructor arguments). Change one executable byte inside it.
  const at = ART.bytecode.length - ART.deployedBytecode.length + 2 + 200
  const tampered = `${ART.bytecode.slice(0, at)}${ART.bytecode.slice(at, at + 2) === 'ff' ? '00' : 'ff'}${ART.bytecode.slice(at + 2)}`
  const bad = await deploy(tampered)
  const vb = await verifyDeployment({ client, chainId, address: bad.address, artifact: ART, txHash: bad.hash, skipExplorer: true })
  check('F3', 'A build with one changed executable byte is a mismatch (and its creation input differs too)', vb.verdict === 'mismatch' && vb.checks.find((c) => c.id === 'creation-input')?.status === 'fail', `${vb.verdict} ${JSON.stringify(vb.checks.filter((c) => c.status === 'fail').map((c) => c.id))}`)
  const s = ART.bytecode.length
  const metaFlipped = `${ART.bytecode.slice(0, s - 20)}${ART.bytecode.slice(s - 20, s - 18) === 'ff' ? '00' : 'ff'}${ART.bytecode.slice(s - 18)}`
  const other = await deploy(metaFlipped)
  const vm = await verifyDeployment({ client, chainId, address: other.address, artifact: ART, txHash: other.hash, skipExplorer: true })
  check('F4', 'Same executable code with different metadata is reported as such', vm.verdict === 'same-code-different-metadata', vm.verdict)
  const vs = await verifyDeployment({ client, chainId, address: ALICE, artifact: ART, skipExplorer: true })
  check('F5', 'An address with no contract is reported as no code', vs.verdict === 'no-code', vs.verdict)

  // ---- behaviour on the real EVM ----
  const salt = evaluatorSalt('fork-evaluator')
  const id = idOf(ALICE, salt)
  const { hash: cfgHash } = await canonicalConfigHash(getTemplate('api-research-report')!.build())
  const first = await call(ALICE, 'publishVersion', [salt, cfgHash, h(7)])
  if (!first.ok) throw new Error(`first publish failed: ${first.error}`)
  gas['publish #1 (new evaluator)'] = first.gas
  check('F6', 'First publish creates the evaluator and version 1, with both events', first.logs.map((l) => l.name).join() === 'EvaluatorCreated,VersionPublished', first.logs.map((l) => l.name).join())
  check('F7', 'evaluatorIdFor matches an independent keccak256(abi.encode(owner, salt))', (await read<Hex>('evaluatorIdFor', [ALICE, salt])) === id, 'ids differ')
  const dup = await call(ALICE, 'publishVersion', [salt, cfgHash, h(0)])
  check('F8', 'The same config hash again reverts ConfigAlreadyRegistered', !dup.ok && dup.error === 'ConfigAlreadyRegistered', JSON.stringify(dup))
  check('F9', 'A zero config hash reverts ZeroConfigHash', (await call(ALICE, 'publishVersion', [salt, h(0), h(0)]) as { error?: string }).error === 'ZeroConfigHash', 'unexpected')
  check('F10', 'Another address cannot deprecate Alice\'s version (EvaluatorNotFound) and cannot publish into her evaluator', (await call(EVE, 'deprecateVersion', [salt, 1, h(0)]) as { error?: string }).error === 'EvaluatorNotFound' && (await call(EVE, 'publishVersion', [salt, h(99), h(0)]).then((r) => r.ok)) && (await read<[Address, bigint, number]>('getEvaluator', [id]))[2] === 1, 'an outsider changed Alice\'s evaluator')
  const withValue = await call(ALICE, 'publishVersion', [salt, h(5), h(0)], 1n)
  const balanceBefore = await pub.getBalance({ address: registry })
  const plainHash = await wallet.sendTransaction({ account: ALICE, to: registry, value: 1n, gas: 100_000n, chain: null, ...fees })
  const plainReceipt = await receipt(plainHash)
  const balanceAfter = await pub.getBalance({ address: registry })
  check('F11', 'Native value is refused: a call with value and a plain send both revert, and the registry balance stays unchanged', !withValue.ok && plainReceipt.status === 'reverted' && balanceAfter === balanceBefore, `call with value: ${JSON.stringify(withValue)}; plain send receipt: ${plainReceipt.status}; balance ${balanceBefore} -> ${balanceAfter}`)

  // gas flatness on the real EVM: 2nd, 10th, 100th, 200th version
  const gasAt: Record<number, number> = {}
  // 200 versions on the fork: each transaction takes about a second here. The 1,000-version case runs in Foundry.
  for (let n = 1; n <= 200; n++) {
    const r = await call(BOB, 'publishVersion', [salt, h(1000 + n), h(0)])
    if (!r.ok) throw new Error(`publish ${n} failed: ${r.error}`)
    if ([1, 2, 10, 100, 200].includes(n)) gasAt[n] = r.gas
  }
  const bobId = idOf(BOB, salt)
  const bobCount = (await read<[Address, bigint, number]>('getEvaluator', [bobId]))[2]
  check('F12', 'A second owner has a separate evaluator with the same salt, now holding 200 versions', bobCount === 200 && (await read<[Address, bigint, number]>('getEvaluator', [id]))[2] === 1, `Bob has ${bobCount}`)
  for (const n of [1, 2, 10, 100, 200]) gas[`publish version ${n} (Bob)`] = gasAt[n]
  delete (gasAt)[1]
  const spread = (Math.max(...Object.values(gasAt)) - Math.min(...Object.values(gasAt))) / Math.min(...Object.values(gasAt))
  check('F13', 'Publish gas does not grow with the version count (2nd, 10th, 100th, 200th within 2%)', spread < 0.02, `spread ${(spread * 100).toFixed(2)}%: ${JSON.stringify(gasAt)}`)

  const dep1 = await call(ALICE, 'deprecateVersion', [salt, 1, h(3)])
  if (!dep1.ok) throw new Error(`deprecate failed: ${dep1.error}`)
  gas['deprecate'] = dep1.gas
  check('F14', 'Deprecate works once, emits VersionDeprecated, and a second call reverts AlreadyDeprecated', dep1.logs[0]?.name === 'VersionDeprecated' && (await call(ALICE, 'deprecateVersion', [salt, 1, h(3)]) as { error?: string }).error === 'AlreadyDeprecated', 'unexpected')
  const after = await read<[Hex, Hex, bigint, boolean]>('getVersion', [id, 1])
  check('F15', 'Deprecation changes only the flag: hashes and time are unchanged', after[0] === cfgHash && after[1] === h(7) && after[3] === true, JSON.stringify(after.map(String)))

  // ---- version-count boundary through storage ----
  // _evaluators is the first declared mapping, so its slot is keccak256(abi.encode(key, 0)); the struct packs owner | createdAt | versionCount.
  const packed = (n: bigint, createdAt: bigint, owner: Address) => toHex((n << 224n) | (createdAt << 160n) | BigInt(owner), { size: 32 })
  const created = (await read<[Address, bigint, number]>('getEvaluator', [id]))[1]
  const salt2 = evaluatorSalt('boundary-evaluator')
  const id2 = idOf(ALICE, salt2)
  await call(ALICE, 'publishVersion', [salt2, h(11), h(0)])
  const slot2 = keccak256(concat([id2, pad('0x0', { size: 32 })]))
  await test.setStorageAt({ address: registry, index: slot2, value: packed(0xffffffffn - 1n, created, ALICE) })
  const last = await call(ALICE, 'publishVersion', [salt2, h(12), h(0)])
  const countNow = (await read<[Address, bigint, number]>('getEvaluator', [id2]))[2]
  check('F16', 'At count uint32.max - 1 the next publish succeeds and returns uint32.max', last.ok && countNow === 0xffffffff, JSON.stringify(last))
  const over = await call(ALICE, 'publishVersion', [salt2, h(13), h(0)])
  check('F17', 'At uint32.max the next publish reverts VersionLimitReached and writes nothing', !over.ok && over.error === 'VersionLimitReached' && (await read<[Address, bigint, number]>('getEvaluator', [id2]))[2] === 0xffffffff && (await read<number>('versionOf', [id2, h(13)])) === 0, JSON.stringify(over))

  // ---- registry verification against the real contract ----
  const base = { chainId, registry, owner: ALICE, salt, configHash: cfgHash, version: 1 }
  const vDep = await verifyRegistration(client, base)
  check('F18', 'verifyRegistration: a deprecated version is reported as registered-but-deprecated', vDep.status === 'registered-deprecated', `${vDep.status}: ${vDep.headline}`)
  const live = await call(ALICE, 'publishVersion', [salt, h(21), h(0)])
  const vCur = await verifyRegistration(client, { ...base, configHash: h(21), version: (live.ok ? 2 : 0) })
  check('F19', 'verifyRegistration: a current version is registered-current, read at a block', vCur.status === 'registered-current' && vCur.onchain?.readAtBlock != null, `${vCur.status}`)
  const cases: Array<[string, Partial<typeof base>, string]> = [
    // EVE published her own version 1 with another hash under the same salt in check F10, so her evaluator exists and differs.
    ['wrong owner who has her own evaluator under the same salt', { owner: EVE }, 'mismatch'],
    ['wrong owner who never registered anything', { owner: '0x00000000000000000000000000000000000dead1' }, 'not-registered'],
    ['wrong hash for the version', { configHash: h(22) }, 'mismatch'],
    ['version that does not exist', { version: 99 }, 'not-registered'],
    ['version 0', { version: 0 }, 'not-registered'],
    ['a hash registered under another version', { configHash: h(21), version: 1 }, 'mismatch'],
    ['wrong chain in the record', { chainId: 1 }, 'mismatch'],
  ]
  for (const [name, patch, want] of cases) {
    const r = await verifyRegistration(client, { ...base, ...patch })
    check(`F20-${name.replace(/\W+/g, '-')}`, `verifyRegistration: ${name} gives ${want}`, r.status === want, `${r.status}: ${r.headline}`)
  }
  const sameCodeOther = await verifyRegistration(client, { ...base, registry: other.address })
  check('F21', 'verifyRegistration: a copy built with different metadata passes the code check but holds no registration', sameCodeOther.checks.find((c) => c.id === 'registry')?.status === 'pass' && sameCodeOther.status === 'not-registered', `${sameCodeOther.status}`)
  const changedCode = await verifyRegistration(client, { ...base, registry: bad.address })
  check('F21b', 'verifyRegistration: a contract with changed code is rejected before any read', changedCode.status === 'mismatch' && changedCode.headline.includes('not ArcPilot'), `${changedCode.status}: ${changedCode.headline}`)
  const notReg = await verifyRegistration(client, { ...base, registry: ALICE })
  check('F22', 'verifyRegistration: an address with no code is a mismatch', notReg.status === 'mismatch', notReg.status)

  // ---- report ----
  const failed = results.filter((r) => !r.pass)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed on the local fork`)
  console.log('gas (real EVM, local fork):', gas)
  writeFileSync('docs/qa/registry-fork-results.json', JSON.stringify({ generatedAt: new Date().toISOString(), note: 'Local fork of Arc Testnet. Nothing was sent to the real network.', chainId, passed: results.length - failed.length, total: results.length, gas, results }, null, 2))
  process.exit(failed.length ? 1 : 0)
}

main().catch((e) => { console.error(e); process.exit(2) })
