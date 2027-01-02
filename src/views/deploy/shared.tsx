import { CheckCircle2, CircleAlert, CircleHelp, Info } from 'lucide-react'
import { keccak256, type Hex } from 'viem'
import { compareRuntime, splitMetadata, type CodeArtifact, type VerifyCheck } from '@/chain/bytecode'
import { REGISTRY_ARTIFACT } from '@/chain/registryArtifact'
import { REGISTRY_CHAIN_ID } from '@/chain/registry'
import type { DeploymentRecord } from '@/store/store'

export const ARTIFACT = REGISTRY_ARTIFACT as unknown as CodeArtifact & { abi: ReadonlyArray<{ type: string; name?: string; stateMutability?: string }>; contractName: string }
export const ARC_ID = REGISTRY_CHAIN_ID
export const BYTECODE_KECCAK = keccak256(ARTIFACT.bytecode as Hex)
export const SOURCE_PATH = 'contracts/ArcPilotEvaluatorRegistry.sol'

const WRITE_FUNCTIONS = ['publishVersion', 'deprecateVersion']
const READ_FUNCTIONS = ['evaluatorIdFor', 'getEvaluator', 'getVersion', 'versionOf']
const EVENTS = ['EvaluatorCreated', 'VersionPublished', 'VersionDeprecated']
const ERRORS = ['AlreadyDeprecated', 'ConfigAlreadyRegistered', 'EvaluatorNotFound', 'TimestampOutOfRange', 'VersionLimitReached', 'VersionNotFound', 'ZeroConfigHash']

/** Checks the bundled artifact against the design before the Lab will offer to send it. Pure and synchronous. */
export function artifactSelfChecks(): VerifyCheck[] {
  const names = (t: string) => ARTIFACT.abi.filter((i) => i.type === t).map((i) => i.name ?? '').sort()
  const same = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
  const out: VerifyCheck[] = []
  const add = (id: string, label: string, ok: boolean, detail: string) => out.push({ id, label, status: ok ? 'pass' : 'fail', detail })
  const fnNames = names('function')
  add('abi-functions', 'Exactly the designed functions', same(fnNames, [...WRITE_FUNCTIONS, ...READ_FUNCTIONS]), fnNames.join(', '))
  add('abi-events', 'Exactly the designed events', same(names('event'), EVENTS), names('event').join(', '))
  add('abi-errors', 'Exactly the designed errors', same(names('error'), ERRORS), names('error').join(', '))
  const payable = ARTIFACT.abi.filter((i) => i.stateMutability === 'payable' || i.type === 'receive' || i.type === 'fallback' || i.type === 'constructor')
  add('no-value-or-constructor', 'No constructor, no receive or fallback, nothing payable', payable.length === 0, payable.length ? `found ${payable.map((p) => p.type).join(', ')}` : 'none found')
  add('no-admin', 'No owner, admin, pause, upgrade or token functions', !fnNames.some((n) => /owner|admin|pause|upgrade|transfer|mint|burn|approve|role/i.test(n)), 'checked by function name')
  const creation = ARTIFACT.bytecode.toLowerCase()
  const runtime = ARTIFACT.deployedBytecode.toLowerCase()
  add('creation-contains-runtime', 'Creation code ends with the runtime code (no constructor arguments)', /^0x[0-9a-f]+$/.test(creation) && creation.endsWith(runtime.slice(2)), `creation ${(creation.length - 2) / 2} bytes, runtime ${(runtime.length - 2) / 2} bytes`)
  const meta = splitMetadata(runtime)
  add('metadata', 'The compiler metadata decodes and names the recorded compiler', !meta.error && meta.metadata?.solc === ARTIFACT.compiler.solc, meta.error ?? `solc ${meta.metadata?.solc}, IPFS ${meta.metadata?.ipfs?.slice(0, 14)}…`)
  add('no-links-or-immutables', 'No linked libraries and no immutables', Object.keys(ARTIFACT.linkReferences).length === 0 && Object.keys(ARTIFACT.immutableReferences).length === 0, 'the verifier can compare the whole executable code')
  add('self-consistent', 'The runtime code verifies against itself', compareRuntime(runtime, ARTIFACT).verdict === 'exact', 'sanity check of the verifier')
  return out
}

export function StatusIcon({ status }: { status: VerifyCheck['status'] }) {
  if (status === 'pass') return <CheckCircle2 size={16} className="text-success shrink-0 mt-0.5" aria-label="passed" />
  if (status === 'fail') return <CircleAlert size={16} className="text-danger shrink-0 mt-0.5" aria-label="failed" />
  if (status === 'unavailable') return <CircleHelp size={16} className="text-warn shrink-0 mt-0.5" aria-label="unavailable" />
  return <Info size={16} className="text-subtle shrink-0 mt-0.5" aria-label="information" />
}

export function CheckList({ checks }: { checks: VerifyCheck[] }) {
  return (
    <ul className="grid gap-2.5">
      {checks.map((c) => (
        <li key={c.id} className="flex gap-2.5 text-[13px]">
          <StatusIcon status={c.status} />
          <div className="min-w-0 [overflow-wrap:anywhere]"><span className="text-ink-2 font-medium">{c.label}.</span> <span className="text-muted">{c.detail}</span></div>
        </li>
      ))}
    </ul>
  )
}

export function deploymentMetadata(d: DeploymentRecord, extra: { checks?: VerifyCheck[] } = {}) {
  return {
    schema: 'arcpilot.deployment/1',
    contract: ARTIFACT.contractName,
    note: 'Recorded by ArcPilot from a confirmed receipt (origin deployed-here) or from a pasted address whose code was checked (origin tracked). Not proof of who wrote the source.',
    chainId: d.chainId,
    origin: d.origin,
    status: d.status,
    address: d.address,
    txHash: d.txHash,
    blockNumber: d.blockNumber,
    deployer: d.deployer,
    gasUsed: d.gasUsed,
    recordedAt: d.at,
    creationBytecodeKeccak256: d.bytecodeKeccak,
    compiler: ARTIFACT.compiler,
    source: SOURCE_PATH,
    verification: { verdict: d.verdict ?? null, verifiedAt: d.verifiedAt ?? null, checks: extra.checks ?? [] },
    abi: ARTIFACT.abi,
  }
}
