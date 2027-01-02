import { encodeAbiParameters, isAddress, keccak256, type Address, type Hex } from 'viem'
import { canonicalConfigHash } from '@/engine/canonical'
import type { EvaluatorConfig } from '@/engine/types'
import { compareRuntime, verdictMeaning, type CodeArtifact, type VerifyCheck } from './bytecode'
import { REGISTRY_ARTIFACT } from './registryArtifact'

/**
 * Registry verification (design section 31): given what you expect (chain, registry, owner, config hash, version),
 * read the registry and report every check separately. A failed read is "unavailable", never a negative result.
 */
export const REGISTRY_CHAIN_ID = 5042002

export interface RegistryClient {
  getChainId(): Promise<number>
  getCode(args: { address: Address }): Promise<string | undefined>
  readContract(args: { address: Address; abi: readonly unknown[]; functionName: string; args?: readonly unknown[] }): Promise<unknown>
  getBlockNumber?(): Promise<bigint>
}

export interface ExpectedRegistration {
  chainId: number
  registry: Address
  owner: Address
  /** Either the salt the owner used, or the evaluator ID. At least one is required. */
  salt?: Hex
  evaluatorId?: Hex
  configHash: Hex
  version: number
  /** When given, its canonicalization-v1 hash must equal `configHash`. */
  config?: EvaluatorConfig
}

export type RegistryStatus = 'registered-current' | 'registered-deprecated' | 'not-registered' | 'mismatch' | 'unavailable'

export interface RegistrationReport {
  status: RegistryStatus
  headline: string
  checks: VerifyCheck[]
  onchain?: { evaluatorId: Hex; owner: Address; versionCount: number; configHash?: Hex; metadataHash?: Hex; registeredAt?: number; deprecated?: boolean; readAtBlock?: bigint }
  /** What the result does and does not prove, shown next to it. */
  proves: string
}

const ZERO = '0x0000000000000000000000000000000000000000'
const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
const isRevert = (e: unknown, name: string) => String((e as { message?: string; shortMessage?: string; name?: string })?.message ?? e).includes(name) || String((e as { name?: string })?.name ?? '').includes(name)

const PROVES =
  'A passing result means this owner address registered this hash as this version at that time on Arc Testnet. It does not say who wrote the configuration, whether it is good, or that the owner address belongs to any particular person.'

export function evaluatorIdFor(owner: Address, salt: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [owner, salt]))
}

export async function verifyRegistration(client: RegistryClient, expected: ExpectedRegistration, opts: { walletChainId?: number | null; artifact?: CodeArtifact } = {}): Promise<RegistrationReport> {
  const checks: VerifyCheck[] = []
  const done = (status: RegistryStatus, headline: string, onchain?: RegistrationReport['onchain']): RegistrationReport => ({ status, headline, checks, onchain, proves: PROVES })
  const artifact = (opts.artifact ?? REGISTRY_ARTIFACT) as unknown as CodeArtifact
  const abi = REGISTRY_ARTIFACT.abi as readonly unknown[]
  const read = (functionName: string, args: readonly unknown[]) => client.readContract({ address: expected.registry, abi, functionName, args })

  // 1. Chain ID: expected, RPC and wallet must all be Arc Testnet.
  if (expected.chainId !== REGISTRY_CHAIN_ID) {
    checks.push({ id: 'chain', label: 'Chain ID', status: 'fail', detail: `The record names chain ${expected.chainId}. This registry is only used on Arc Testnet (${REGISTRY_CHAIN_ID}).` })
    return done('mismatch', 'Wrong chain: this registry is only for Arc Testnet.')
  }
  let rpcChain: number
  try {
    rpcChain = await client.getChainId()
  } catch (e) {
    checks.push({ id: 'chain', label: 'Chain ID', status: 'unavailable', detail: `The RPC did not answer: ${e instanceof Error ? e.message : 'unknown error'}.` })
    return done('unavailable', 'The RPC did not answer, so nothing could be checked. This is not a negative result.')
  }
  if (rpcChain !== expected.chainId) {
    checks.push({ id: 'chain', label: 'Chain ID', status: 'fail', detail: `The RPC reports chain ${rpcChain}, not ${expected.chainId}. No contract was called.` })
    return done('mismatch', 'The RPC is on a different chain than the record.')
  }
  if (opts.walletChainId != null && opts.walletChainId !== expected.chainId) {
    checks.push({ id: 'chain', label: 'Chain ID', status: 'fail', detail: `Your wallet is on chain ${opts.walletChainId}, not Arc Testnet (${expected.chainId}). Switch networks before using it.` })
    return done('mismatch', 'Your wallet is on a different chain.')
  }
  checks.push({ id: 'chain', label: 'Chain ID', status: 'pass', detail: `The record, the RPC${opts.walletChainId != null ? ' and your wallet all' : ''} report Arc Testnet (${expected.chainId}).` })

  // 2. Registry address: valid, has code, and the code is ArcPilot's registry.
  if (!isAddress(expected.registry)) {
    checks.push({ id: 'registry', label: 'Registry address', status: 'fail', detail: 'That is not a valid address.' })
    return done('mismatch', 'The registry address is not valid.')
  }
  let code: string | undefined
  try {
    code = await client.getCode({ address: expected.registry })
  } catch (e) {
    checks.push({ id: 'registry', label: 'Registry address', status: 'unavailable', detail: `The code could not be read: ${e instanceof Error ? e.message : 'unknown error'}.` })
    return done('unavailable', 'The registry code could not be read. This is not a negative result.')
  }
  const cmp = compareRuntime(code ?? '', artifact)
  const codeOk = cmp.verdict === 'exact' || cmp.verdict === 'same-code-different-metadata'
  checks.push({ id: 'registry', label: 'Registry address and code', status: codeOk ? 'pass' : 'fail', detail: verdictMeaning(cmp.verdict) })
  if (!codeOk) return done('mismatch', 'The code at this address is not ArcPilot\'s registry.')

  // 3 to 8. Reads. Any non-revert failure is "unavailable".
  try {
    const owner = expected.owner
    if (!isAddress(owner)) {
      checks.push({ id: 'owner', label: 'Evaluator owner', status: 'fail', detail: 'The expected owner is not a valid address.' })
      return done('mismatch', 'The expected owner is not a valid address.')
    }
    let evaluatorId = expected.evaluatorId
    if (expected.salt) {
      const derived = (await read('evaluatorIdFor', [owner, expected.salt])) as Hex
      if (evaluatorId && !same(evaluatorId, derived)) {
        checks.push({ id: 'evaluator-id', label: 'Evaluator ID belongs to the owner', status: 'fail', detail: 'The evaluator ID does not equal keccak256(owner, salt) for this owner and salt.' })
        return done('mismatch', 'The evaluator ID does not belong to this owner and salt.')
      }
      evaluatorId = derived
      checks.push({ id: 'evaluator-id', label: 'Evaluator ID belongs to the owner', status: 'pass', detail: 'The ID is the registry\'s own keccak256(owner, salt).' })
    }
    if (!evaluatorId) {
      checks.push({ id: 'evaluator-id', label: 'Evaluator ID belongs to the owner', status: 'fail', detail: 'Give a salt or an evaluator ID.' })
      return done('mismatch', 'No salt or evaluator ID was given.')
    }

    const [chainOwner, , versionCountRaw] = (await read('getEvaluator', [evaluatorId])) as readonly [Address, bigint, number | bigint]
    const versionCount = Number(versionCountRaw)
    if (same(chainOwner, ZERO)) {
      checks.push({ id: 'owner', label: 'Evaluator owner', status: 'fail', detail: 'No evaluator exists with this ID.' })
      return done('not-registered', 'This evaluator is not registered.')
    }
    const ownerOk = same(chainOwner, owner)
    checks.push({ id: 'owner', label: 'Evaluator owner', status: ownerOk ? 'pass' : 'fail', detail: ownerOk ? `The evaluator belongs to ${chainOwner}.` : `The evaluator belongs to ${chainOwner}, not ${owner}.` })
    if (!ownerOk) return done('mismatch', 'The evaluator belongs to a different address.', { evaluatorId, owner: chainOwner, versionCount })

    if (expected.config) {
      const recomputed = (await canonicalConfigHash(expected.config)).hash
      const ok = same(recomputed, expected.configHash)
      checks.push({ id: 'config-recompute', label: 'Configuration hashes to the expected hash', status: ok ? 'pass' : 'fail', detail: ok ? 'The supplied configuration, canonicalized with arcpilot-canon/1, gives exactly this hash.' : `The supplied configuration hashes to ${recomputed}, not ${expected.configHash}. It has changed since this hash was made, or it is a different configuration.` })
      if (!ok) return done('mismatch', 'The configuration does not match the hash.', { evaluatorId, owner: chainOwner, versionCount })
    }

    const versionOk = Number.isInteger(expected.version) && expected.version >= 1 && expected.version <= versionCount
    checks.push({ id: 'version-range', label: 'Version number exists', status: versionOk ? 'pass' : 'fail', detail: versionOk ? `Version ${expected.version} of ${versionCount}.` : `Version ${expected.version} does not exist: this evaluator has ${versionCount} version(s).` })
    if (!versionOk) return done('not-registered', 'That version is not registered.', { evaluatorId, owner: chainOwner, versionCount })

    const [chainHash, metadataHash, registeredAt, deprecated] = (await read('getVersion', [evaluatorId, expected.version])) as readonly [Hex, Hex, bigint, boolean]
    const hashOk = same(chainHash, expected.configHash)
    checks.push({ id: 'config-hash', label: 'Config hash equals the registered hash', status: hashOk ? 'pass' : 'fail', detail: hashOk ? 'The registered hash is exactly the expected hash.' : `Version ${expected.version} holds ${chainHash}, not ${expected.configHash}.` })
    let readAtBlock: bigint | undefined
    try { readAtBlock = await client.getBlockNumber?.() } catch { /* the block number is only for display */ }
    const onchain = { evaluatorId, owner: chainOwner, versionCount, configHash: chainHash, metadataHash, registeredAt: Number(registeredAt), deprecated, readAtBlock }
    if (!hashOk) return done('mismatch', 'The registered hash differs from the expected hash.', onchain)

    const byHash = Number(await read('versionOf', [evaluatorId, expected.configHash]))
    const indexOk = byHash === expected.version
    checks.push({ id: 'version-index', label: 'Hash maps back to this version', status: indexOk ? 'pass' : 'fail', detail: indexOk ? `The hash is registered as version ${byHash} and nowhere else.` : `The hash is registered as version ${byHash}, not ${expected.version}.` })
    if (!indexOk) return done('mismatch', 'The hash is registered under a different version.', onchain)

    checks.push({ id: 'time', label: 'Registration time', status: 'info', detail: `Registered at ${new Date(Number(registeredAt) * 1000).toISOString()} (block time)${readAtBlock != null ? `; read at block ${readAtBlock}` : ''}.` })
    checks.push({ id: 'deprecated', label: 'Deprecated status', status: deprecated ? 'fail' : 'pass', detail: deprecated ? 'The owner has deprecated this version. It stays readable forever, but it is no longer the owner\'s recommended version.' : 'Not deprecated.' })
    return deprecated ? done('registered-deprecated', 'Registered, but the owner has deprecated this version.', onchain) : done('registered-current', 'Registered and current.', onchain)
  } catch (e) {
    if (isRevert(e, 'VersionNotFound')) {
      checks.push({ id: 'version-range', label: 'Version number exists', status: 'fail', detail: 'The registry reports that version does not exist.' })
      return done('not-registered', 'That version is not registered.')
    }
    checks.push({ id: 'read', label: 'Registry read', status: 'unavailable', detail: `A read failed: ${e instanceof Error ? e.message : 'unknown error'}. This is not a negative result.` })
    return done('unavailable', 'A read failed, so the registration could not be checked.')
  }
}
