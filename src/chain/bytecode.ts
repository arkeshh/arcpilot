import { getChain } from '@/onchain-facts'

/**
 * Deployed-bytecode verification. A hash of the whole code is the wrong tool: the compiler appends a CBOR metadata
 * trailer that depends on source paths and settings, `immutable` variables patch values into the code, and linked
 * libraries leave address placeholders. This compares the executable part, masks immutables, decodes the trailer and
 * reports every finding separately. Design: contracts/ArcPilotEvaluatorRegistry-design.md, section 30.
 */

export interface ArtifactRange { start: number; length: number }
export interface CodeArtifact {
  contractName: string
  /** Creation bytecode, 0x-prefixed. */
  bytecode: string
  /** Runtime bytecode, 0x-prefixed. */
  deployedBytecode: string
  /** AST id -> byte ranges patched at deploy time. Empty for a contract with no immutables. */
  immutableReferences: Record<string, ArtifactRange[]>
  /** File -> library -> placeholder ranges. Must be empty to verify. */
  linkReferences: Record<string, Record<string, ArtifactRange[]>>
  compiler: { solc: string; evmVersion: string; optimizer: boolean; optimizerRuns: number; bytecodeHash: string }
}

export type CheckStatus = 'pass' | 'fail' | 'info' | 'unavailable'
export interface VerifyCheck { id: string; label: string; status: CheckStatus; detail: string }
export type CodeVerdict = 'exact' | 'same-code-different-metadata' | 'mismatch' | 'cannot-verify' | 'no-code'

export interface DecodedMetadata { solc?: string; ipfs?: string; bzzr0?: string; bzzr1?: string; experimental?: boolean }
export interface SplitCode { executable: string; trailerHex?: string; metadata?: DecodedMetadata; error?: string }

const strip0x = (h: string) => (h.startsWith('0x') || h.startsWith('0X') ? h.slice(2) : h).toLowerCase()
const isHex = (h: string) => /^[0-9a-f]*$/.test(h) && h.length % 2 === 0
const bytesOf = (hex: string) => hex.match(/../g)?.map((b) => parseInt(b, 16)) ?? []
const toHex = (b: number[]) => b.map((x) => x.toString(16).padStart(2, '0')).join('')

/** A minimal CBOR reader for the one shape solc writes: a small map of text keys to bytes, text, bool or uint. */
function decodeCbor(b: number[]): DecodedMetadata {
  let i = 0
  const need = (n: number) => { if (i + n > b.length) throw new Error('metadata ends early') }
  const head = () => {
    need(1)
    const first = b[i++]
    const major = first >> 5
    let info = first & 31
    if (info === 24) { need(1); info = b[i++] } else if (info === 25) { need(2); info = (b[i] << 8) | b[i + 1]; i += 2 } else if (info > 25 && info < 31) throw new Error('unsupported CBOR length')
    return { major, info }
  }
  const item = (): unknown => {
    const { major, info } = head()
    if (major === 0) return info
    if (major === 2) { need(info); const v = toHex(b.slice(i, i + info)); i += info; return { bytes: v } }
    if (major === 3) { need(info); const v = String.fromCharCode(...b.slice(i, i + info)); i += info; return v }
    if (major === 7 && (info === 20 || info === 21)) return info === 21
    throw new Error(`unsupported CBOR item (major ${major})`)
  }
  const { major, info: pairs } = head()
  if (major !== 5) throw new Error('metadata is not a CBOR map')
  const out: DecodedMetadata = {}
  for (let p = 0; p < pairs; p++) {
    const key = item()
    const value = item()
    if (typeof key !== 'string') throw new Error('metadata key is not text')
    if (key === 'solc' && typeof value === 'object' && value && 'bytes' in value) {
      const v = bytesOf((value as { bytes: string }).bytes)
      out.solc = v.length === 3 ? v.join('.') : toHex(v)
    } else if ((key === 'ipfs' || key === 'bzzr0' || key === 'bzzr1') && typeof value === 'object' && value && 'bytes' in value) {
      out[key] = (value as { bytes: string }).bytes
    } else if (key === 'experimental' && typeof value === 'boolean') out.experimental = value
    else if (key === 'solc' && typeof value === 'string') out.solc = value
  }
  if (i !== b.length) throw new Error('trailing bytes after the metadata map')
  return out
}

/** Split runtime code into the executable part and the CBOR trailer (length in the last two bytes, big-endian). */
export function splitMetadata(code: string): SplitCode {
  const hex = strip0x(code)
  if (!isHex(hex)) return { executable: hex, error: 'The code is not valid hexadecimal' }
  const total = hex.length / 2
  if (total < 3) return { executable: hex, error: 'The code is too short to carry a metadata trailer' }
  const len = parseInt(hex.slice(-4), 16)
  if (len === 0 || len + 2 > total) return { executable: hex, error: 'The metadata length in the last two bytes does not fit the code' }
  const start = (total - 2 - len) * 2
  const trailerHex = hex.slice(start, -4)
  try {
    return { executable: hex.slice(0, start), trailerHex, metadata: decodeCbor(bytesOf(trailerHex)) }
  } catch (e) {
    return { executable: hex, trailerHex, error: `The metadata trailer does not decode: ${e instanceof Error ? e.message : 'unknown error'}` }
  }
}

export function maskRanges(hex: string, ranges: ArtifactRange[]): string {
  const h = strip0x(hex)
  let out = h
  for (const r of ranges) {
    if (r.start < 0 || r.length < 0 || (r.start + r.length) * 2 > h.length) throw new Error('An immutable range lies outside the code')
    out = out.slice(0, r.start * 2) + '00'.repeat(r.length) + out.slice((r.start + r.length) * 2)
  }
  return out
}

export interface RuntimeComparison { verdict: CodeVerdict; checks: VerifyCheck[]; immutableValues: Array<{ start: number; length: number; value: string }> }

/** Compare on-chain runtime code with the artifact. Pure: pass in the code you read. */
export function compareRuntime(onchainCode: string, artifact: CodeArtifact): RuntimeComparison {
  const checks: VerifyCheck[] = []
  const chain = strip0x(onchainCode)
  const immutableValues: RuntimeComparison['immutableValues'] = []
  if (chain.length === 0) {
    checks.push({ id: 'code-present', label: 'Contract code exists', status: 'fail', detail: 'There is no code at this address: it is not a contract, or it was destroyed.' })
    return { verdict: 'no-code', checks, immutableValues }
  }
  checks.push({ id: 'code-present', label: 'Contract code exists', status: 'pass', detail: `${chain.length / 2} bytes of runtime code.` })

  const linked = Object.values(artifact.linkReferences).flatMap((libs) => Object.values(libs).flat())
  if (linked.length) {
    checks.push({ id: 'link-references', label: 'No linked libraries', status: 'unavailable', detail: 'The artifact has library placeholders, which this verifier does not resolve. It will not guess.' })
    return { verdict: 'cannot-verify', checks, immutableValues }
  }
  checks.push({ id: 'link-references', label: 'No linked libraries', status: 'pass', detail: 'The artifact has no library placeholders.' })

  const expected = splitMetadata(artifact.deployedBytecode)
  const actual = splitMetadata(chain)
  if (expected.error) {
    checks.push({ id: 'artifact-trailer', label: 'Artifact metadata trailer decodes', status: 'fail', detail: expected.error })
    return { verdict: 'cannot-verify', checks, immutableValues }
  }
  checks.push(
    actual.error
      ? { id: 'chain-trailer', label: 'On-chain metadata trailer decodes', status: 'fail', detail: actual.error }
      : { id: 'chain-trailer', label: 'On-chain metadata trailer decodes', status: 'pass', detail: `Compiler ${actual.metadata?.solc ?? 'unknown'}${actual.metadata?.ipfs ? `, IPFS ${actual.metadata.ipfs.slice(0, 12)}...` : ''}.` },
  )

  // Compare the executable part with immutable ranges zeroed in both. Ranges are offsets into the whole runtime code.
  const ranges = Object.values(artifact.immutableReferences).flat()
  let expectedExec = expected.executable
  let actualExec = actual.error ? chain : actual.executable
  try {
    expectedExec = maskRanges(expectedExec, ranges)
    actualExec = maskRanges(actualExec, ranges)
  } catch (e) {
    checks.push({ id: 'immutables', label: 'Immutable values masked', status: 'fail', detail: e instanceof Error ? e.message : 'Invalid immutable range' })
    return { verdict: 'cannot-verify', checks, immutableValues }
  }
  for (const r of ranges) immutableValues.push({ ...r, value: `0x${chain.slice(r.start * 2, (r.start + r.length) * 2)}` })
  checks.push({ id: 'immutables', label: 'Immutable values masked', status: ranges.length ? 'info' : 'pass', detail: ranges.length ? `${ranges.length} immutable range(s) were zeroed before comparing; their on-chain values are listed.` : 'The contract has no immutable variables, so nothing was masked.' })

  const same = expectedExec === actualExec
  if (!same) {
    const a = actualExec
    const e = expectedExec
    let at = 0
    while (at < Math.min(a.length, e.length) && a[at] === e[at]) at++
    checks.push({ id: 'executable', label: 'Executable code matches', status: 'fail', detail: a.length !== e.length ? `The code differs: ${a.length / 2} bytes on chain, ${e.length / 2} expected. First difference at byte ${Math.floor(at / 2)}.` : `The code differs. First difference at byte ${Math.floor(at / 2)}.` })
    return { verdict: 'mismatch', checks, immutableValues }
  }
  checks.push({ id: 'executable', label: 'Executable code matches', status: 'pass', detail: `${expectedExec.length / 2} bytes of executable code are identical${ranges.length ? ' (immutables masked)' : ''}.` })

  const solcOk = !!actual.metadata?.solc && actual.metadata.solc === expected.metadata?.solc
  checks.push({ id: 'solc', label: 'Compiler version matches', status: solcOk ? 'pass' : 'info', detail: solcOk ? `Both report solc ${expected.metadata?.solc}.` : `On chain: ${actual.metadata?.solc ?? 'not readable'}; expected: ${expected.metadata?.solc ?? 'not readable'}.` })
  const sameMeta = !actual.error && actual.trailerHex === expected.trailerHex
  checks.push({ id: 'metadata-hash', label: 'Metadata hash matches', status: sameMeta ? 'pass' : 'info', detail: sameMeta ? 'The metadata trailer is byte-identical, so the source, paths and settings behind it match.' : 'The executable code is identical but the metadata differs: it was compiled from different source paths or settings. Not a code difference, but not a byte-exact rebuild either.' })
  return { verdict: sameMeta ? 'exact' : 'same-code-different-metadata', checks, immutableValues }
}

/** What a reader may and may not conclude from a verdict. Shown next to the result. */
export function verdictMeaning(v: CodeVerdict): string {
  switch (v) {
    case 'exact': return 'The runtime code, including its compiler metadata, is the same as ArcPilot\'s build of this contract.'
    case 'same-code-different-metadata': return 'The executable code is the same as ArcPilot\'s build. The compiler metadata differs, so it was built from different source paths or settings.'
    case 'mismatch': return 'The code at this address is NOT ArcPilot\'s build of this contract. Do not trust it as the registry.'
    case 'cannot-verify': return 'This verifier cannot decide. Nothing is claimed.'
    case 'no-code': return 'There is no contract at this address.'
  }
}

// ----- creation check (strongest evidence, for a deployment ArcPilot's lab sent) -----

export interface TxLike { hash: string; to?: string | null; input?: string; data?: string }
export interface ReceiptLike { status: string | number | boolean; contractAddress?: string | null; transactionHash?: string }
export interface CreationClient {
  getTransaction(args: { hash: `0x${string}` }): Promise<TxLike>
  getTransactionReceipt(args: { hash: `0x${string}` }): Promise<ReceiptLike>
}

export async function verifyCreation(client: CreationClient, txHash: string, address: string, artifact: CodeArtifact): Promise<VerifyCheck[]> {
  const checks: VerifyCheck[] = []
  try {
    const [tx, receipt] = await Promise.all([client.getTransaction({ hash: txHash as `0x${string}` }), client.getTransactionReceipt({ hash: txHash as `0x${string}` })])
    const ok = receipt.status === 'success' || receipt.status === 1 || receipt.status === true || receipt.status === '0x1'
    checks.push({ id: 'creation-status', label: 'Creation transaction succeeded', status: ok ? 'pass' : 'fail', detail: ok ? 'The receipt reports success.' : 'The receipt does not report success.' })
    checks.push({ id: 'creation-to', label: 'Transaction created a contract', status: tx.to == null ? 'pass' : 'fail', detail: tx.to == null ? 'It has no recipient, so it is a contract creation.' : 'It was sent to an address, so it is not a creation.' })
    const input = strip0x(tx.input ?? tx.data ?? '')
    const sameInput = input === strip0x(artifact.bytecode)
    checks.push({ id: 'creation-input', label: 'Creation code matches the build', status: sameInput ? 'pass' : 'fail', detail: sameInput ? 'The transaction input is exactly ArcPilot\'s creation bytecode (the constructor takes no arguments).' : 'The transaction input is not ArcPilot\'s creation bytecode.' })
    const sameAddr = !!receipt.contractAddress && receipt.contractAddress.toLowerCase() === address.toLowerCase()
    checks.push({ id: 'creation-address', label: 'Receipt names this address', status: sameAddr ? 'pass' : 'fail', detail: sameAddr ? 'The receipt\'s contract address equals the address being verified.' : `The receipt says ${receipt.contractAddress ?? 'no contract address'}.` })
  } catch (e) {
    checks.push({ id: 'creation', label: 'Creation transaction readable', status: 'unavailable', detail: `The transaction could not be read: ${e instanceof Error ? e.message : 'unknown error'}.` })
  }
  return checks
}

// ----- explorer record (compiler settings cannot be read from code) -----

export interface ExplorerResult { check: VerifyCheck; verified: boolean | null }

export async function explorerRecord(chainId: number, address: string, artifact: CodeArtifact, fetcher: typeof fetch = fetch): Promise<ExplorerResult> {
  const chain = getChain(chainId)
  if (!chain) return { verified: null, check: { id: 'explorer', label: 'Explorer verification record', status: 'unavailable', detail: 'No explorer is registered for this chain.' } }
  try {
    const res = await fetcher(`${chain.explorerBase}/api/v2/smart-contracts/${address}`, { headers: { accept: 'application/json' } })
    if (res.status === 404) return { verified: false, check: { id: 'explorer', label: 'Explorer verification record', status: 'info', detail: 'The explorer has no verified source for this address.' } }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const j = (await res.json()) as { is_verified?: boolean; compiler_version?: string; evm_version?: string; optimization_enabled?: boolean; optimization_runs?: number | null }
    if (!j.is_verified) return { verified: false, check: { id: 'explorer', label: 'Explorer verification record', status: 'info', detail: 'The explorer lists the address but not as source-verified.' } }
    const mismatches: string[] = []
    const want = artifact.compiler
    if (j.compiler_version && !j.compiler_version.includes(want.solc)) mismatches.push(`compiler ${j.compiler_version} (expected ${want.solc})`)
    if (j.evm_version && j.evm_version !== want.evmVersion) mismatches.push(`EVM ${j.evm_version} (expected ${want.evmVersion})`)
    if (typeof j.optimization_enabled === 'boolean' && j.optimization_enabled !== want.optimizer) mismatches.push('optimizer setting')
    if (j.optimization_runs != null && j.optimization_runs !== want.optimizerRuns) mismatches.push(`optimizer runs ${j.optimization_runs} (expected ${want.optimizerRuns})`)
    return mismatches.length
      ? { verified: true, check: { id: 'explorer', label: 'Explorer verification record', status: 'info', detail: `Source-verified on the explorer, but its settings differ from ArcPilot's build: ${mismatches.join('; ')}.` } }
      : { verified: true, check: { id: 'explorer', label: 'Explorer verification record', status: 'pass', detail: `Source-verified on the explorer with the same compiler (${want.solc}), EVM version, optimizer and runs as ArcPilot's build.` } }
  } catch (e) {
    return { verified: null, check: { id: 'explorer', label: 'Explorer verification record', status: 'unavailable', detail: `The explorer could not be read (${e instanceof Error ? e.message : 'unknown error'}). That is "unavailable", not "unverified".` } }
  }
}

// ----- the whole verification -----

export interface DeploymentVerifyClient extends Partial<CreationClient> {
  getCode(args: { address: `0x${string}` }): Promise<string | undefined>
}
export interface DeploymentVerification { verdict: CodeVerdict; checks: VerifyCheck[]; immutableValues: RuntimeComparison['immutableValues'] }

export async function verifyDeployment(args: {
  client: DeploymentVerifyClient
  chainId: number
  address: string
  artifact: CodeArtifact
  txHash?: string
  fetcher?: typeof fetch
  skipExplorer?: boolean
}): Promise<DeploymentVerification> {
  let code = ''
  const checks: VerifyCheck[] = []
  try {
    code = (await args.client.getCode({ address: args.address as `0x${string}` })) ?? ''
  } catch (e) {
    return { verdict: 'cannot-verify', immutableValues: [], checks: [{ id: 'code-read', label: 'Code readable', status: 'unavailable', detail: `The RPC could not return the code: ${e instanceof Error ? e.message : 'unknown error'}. This is not a negative result.` }] }
  }
  const cmp = compareRuntime(code, args.artifact)
  checks.push(...cmp.checks)
  if (args.txHash && args.client.getTransaction && args.client.getTransactionReceipt) checks.push(...(await verifyCreation(args.client as CreationClient, args.txHash, args.address, args.artifact)))
  if (!args.skipExplorer) checks.push((await explorerRecord(args.chainId, args.address, args.artifact, args.fetcher)).check)
  return { verdict: cmp.verdict, checks, immutableValues: cmp.immutableValues }
}
