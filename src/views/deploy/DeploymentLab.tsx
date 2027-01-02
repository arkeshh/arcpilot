import { useState } from 'react'
import { ConnectKitButton } from 'connectkit'
import { Download, ExternalLink, Rocket, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { arcTestnet } from 'viem/chains'
import type { Hex } from 'viem'
import { useAccount, useSwitchChain, useWalletClient } from 'wagmi'
import { classifySendError, waitForReceipt } from '@/chain/tx'
import { makeClient } from '@/chain/erc8183'
import { rpcFor } from '@/chain/rpc'
import { verifyDeployment, type VerifyCheck } from '@/chain/bytecode'
import { useNetworkStatus } from '@/hooks/useNetworkStatus'
import { buildAddressExplorerUrl, buildTxExplorerUrl, getChain } from '@/onchain-facts'
import { Amount, formatGasAmount, gasTokenDecimalsFor } from '@/onchain-money'
import { actions, useStore, type DeploymentRecord } from '@/store/store'
import { useNav } from '@/nav'
import { useConfirm } from '@/ui/confirm'
import { CopyValue, Notice, PageHeader, Panel, Stat, download, fmtTime } from '@/ui/primitives'
import { ARC_ID, ARTIFACT, BYTECODE_KECCAK, CheckList, SOURCE_PATH, artifactSelfChecks, deploymentMetadata } from './shared'

type Phase =
  | { kind: 'idle' }
  | { kind: 'awaiting-wallet' }
  | { kind: 'submitted'; hash: Hex; elapsedMs: number; rpcErrors: number }
  | { kind: 'unconfirmed'; hash: Hex }
  | { kind: 'confirmed'; record: DeploymentRecord; checks: VerifyCheck[] }
  | { kind: 'failed'; hash: Hex; message: string }
  | { kind: 'stopped'; message: string }

interface Preflight { gas: bigint; gasPrice: bigint; cost: bigint; balance: bigint; checks: VerifyCheck[] }

const fmtNative = (raw: bigint) => formatGasAmount(ARC_ID, Amount.fromRaw(raw, gasTokenDecimalsFor(ARC_ID)))

export default function DeploymentLab() {
  const go = useNav()
  const confirm = useConfirm()
  const chain = getChain(ARC_ID)
  const status = useNetworkStatus()
  const { address, isConnected, chainId: walletChain } = useAccount()
  const { switchChainAsync, isPending: switching } = useSwitchChain()
  const { data: walletClient } = useWalletClient()
  const deployments = useStore((s) => s.deployments)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [pre, setPre] = useState<Preflight | null>(null)
  const [busy, setBusy] = useState(false)
  const self = artifactSelfChecks()
  const selfOk = self.every((c) => c.status === 'pass')
  const rpc = rpcFor(ARC_ID) ?? chain?.rpcUrls[0] ?? ''
  const walletOnArc = walletChain === ARC_ID
  const last = deployments.find((d) => d.status === 'confirmed')
  const sending = phase.kind === 'awaiting-wallet' || phase.kind === 'submitted'

  const runPreflight = async () => {
    if (!address) return
    setBusy(true)
    const checks: VerifyCheck[] = []
    try {
      const client = makeClient(rpc)
      const rpcChain = await client.getChainId()
      checks.push({ id: 'rpc-chain', label: 'RPC chain ID', status: rpcChain === ARC_ID ? 'pass' : 'fail', detail: `the RPC reports ${rpcChain}; Arc Testnet is ${ARC_ID}` })
      if (rpcChain !== ARC_ID) { setPre(null); checks.push({ id: 'stop', label: 'Stopped', status: 'fail', detail: 'Nothing was estimated because the RPC is not Arc Testnet.' }); setPhase({ kind: 'stopped', message: checks.map((c) => `${c.label}: ${c.detail}`).join(' ') }); return }
      const [gas, gasPrice, balance] = await Promise.all([client.estimateGas({ account: address, data: ARTIFACT.bytecode as Hex }), client.getGasPrice(), client.getBalance({ address })])
      const cost = gas * gasPrice
      checks.push({ id: 'gas', label: 'Gas estimate', status: 'info', detail: `${gas.toLocaleString()} gas units at ${(Number(gasPrice) / 1e9).toFixed(2)} gwei, about ${fmtNative(cost)} USDC (an estimate; the wallet shows the final fee)` })
      checks.push({ id: 'balance', label: 'Wallet balance', status: balance >= cost * 2n ? 'pass' : 'fail', detail: `${fmtNative(balance)} USDC on Arc Testnet (USDC is also the gas token, so this is one balance)` })
      setPre({ gas, gasPrice, cost, balance, checks })
      setPhase({ kind: 'idle' })
    } catch (e) {
      const c = classifySendError(e)
      setPre(null)
      toast.error(c.kind === 'rpc' ? 'The RPC did not answer. Try again in a few seconds.' : 'Could not estimate the deployment.')
    } finally {
      setBusy(false)
    }
  }

  const switchToArc = async () => {
    try { await switchChainAsync({ chainId: ARC_ID }) } catch (e) { toast.error(classifySendError(e).message) }
  }

  const deploy = async () => {
    if (!address || !walletClient || !pre) return
    const ok = await confirm({
      title: 'Send this deployment to Arc Testnet?',
      confirmLabel: 'Continue to my wallet',
      body: (
        <div className="grid gap-2 text-[13px]">
          <p>Your wallet will open and ask you to approve a real transaction on <b>Arc Testnet (chain {ARC_ID})</b>. Nothing is sent until you approve it there.</p>
          <ul className="grid gap-1 card-inner p-3">
            <li>Contract: <b>ArcPilotEvaluatorRegistry</b> (no constructor arguments, no owner, no upgrade path)</li>
            <li>From: <span className="mono break-all">{address}</span></li>
            <li>Creation code keccak256: <span className="mono break-all">{BYTECODE_KECCAK}</span></li>
            <li>Estimated fee: about {fmtNative(pre.cost)} testnet USDC</li>
          </ul>
          <p className="text-muted">This is a testnet. ArcPilot never deploys to mainnet and never holds your keys.</p>
        </div>
      ),
    })
    if (!ok) return
    setBusy(true)
    setPhase({ kind: 'awaiting-wallet' })
    try {
      const client = makeClient(rpc)
      const [rpcChain, walletId] = await Promise.all([client.getChainId(), walletClient.getChainId()])
      if (rpcChain !== ARC_ID || walletId !== ARC_ID) {
        setPhase({ kind: 'stopped', message: `Stopped before sending: the RPC is on chain ${rpcChain} and the wallet is on chain ${walletId}; both must be ${ARC_ID}.` })
        return
      }
      let hash: Hex
      try {
        hash = await walletClient.sendTransaction({ account: address, chain: arcTestnet, data: ARTIFACT.bytecode as Hex })
      } catch (e) {
        const c = classifySendError(e)
        setPhase({ kind: 'stopped', message: c.message })
        return
      }
      setPhase({ kind: 'submitted', hash, elapsedMs: 0, rpcErrors: 0 })
      const out = await waitForReceipt(client, hash, { onTick: (elapsedMs, rpcErrors) => setPhase({ kind: 'submitted', hash, elapsedMs, rpcErrors }) })
      if (out.kind === 'timeout') { setPhase({ kind: 'unconfirmed', hash }); return }
      const r = out.receipt
      if (r.status !== 'success' || !r.contractAddress) {
        actions.addDeployment({ chainId: ARC_ID, contract: 'ArcPilotEvaluatorRegistry', origin: 'deployed-here', status: 'failed', address: null, txHash: hash, blockNumber: r.blockNumber?.toString() ?? null, deployer: address, gasUsed: r.gasUsed?.toString() ?? null, bytecodeKeccak: BYTECODE_KECCAK, solc: ARTIFACT.compiler.solc, note: 'The transaction was mined and reverted.' })
        setPhase({ kind: 'failed', hash, message: 'The transaction was mined but reverted, so no contract exists. It was recorded as failed.' })
        return
      }
      const v = await verifyDeployment({ client, chainId: ARC_ID, address: r.contractAddress, artifact: ARTIFACT, txHash: hash })
      const record = actions.addDeployment({ chainId: ARC_ID, contract: 'ArcPilotEvaluatorRegistry', origin: 'deployed-here', status: 'confirmed', address: r.contractAddress, txHash: hash, blockNumber: r.blockNumber?.toString() ?? null, deployer: address, gasUsed: r.gasUsed?.toString() ?? null, bytecodeKeccak: BYTECODE_KECCAK, solc: ARTIFACT.compiler.solc, verdict: v.verdict, verifiedAt: new Date().toISOString() })
      setPhase({ kind: 'confirmed', record, checks: v.checks })
      toast.success('Deployment confirmed onchain')
    } catch (e) {
      setPhase({ kind: 'stopped', message: classifySendError(e).message })
    } finally {
      setBusy(false)
    }
  }

  const canDeploy = isConnected && walletOnArc && selfOk && !!pre && !!walletClient && !busy && !sending && pre.checks.every((c) => c.status !== 'fail')

  return (
    <div className="grid gap-5">
      <PageHeader
        title="Contract Deployment Lab"
        subtitle="Deploy ArcPilotEvaluatorRegistry to Arc Testnet from your own wallet. Nothing is sent until you approve it in the wallet."
        actions={<button className="btn" onClick={() => go('deployments')}>Deployment History</button>}
      />
      <Notice tone="info" title="Testnet only, never automatic">
        The Lab has no mainnet path. It refuses to send unless the RPC and your wallet are both on chain {ARC_ID}, asks you to confirm, and records a deployment only after the chain returns a successful receipt with a contract address. ArcPilot does not compile in the browser: it sends the bytecode Foundry built from <span className="mono">{SOURCE_PATH}</span>.
      </Notice>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="1. Network and contract">
          <dl className="grid grid-cols-[150px_1fr] gap-y-2.5 text-[13px] items-center">
            <dt className="text-subtle">Network</dt><dd>Arc Testnet, chain ID {ARC_ID}</dd>
            <dt className="text-subtle">RPC</dt><dd className="mono break-all">{rpc}</dd>
            <dt className="text-subtle">RPC status</dt><dd>{status.isLoading ? 'Checking…' : status.data ? (status.data.id === ARC_ID ? `Connected, block ${status.data.block}` : `Wrong chain: ${status.data.id}`) : 'Unreachable'}</dd>
            <dt className="text-subtle">Contract</dt><dd>{ARTIFACT.contractName}</dd>
            <dt className="text-subtle">Compiler</dt><dd className="mono">solc {ARTIFACT.compiler.solc}, {ARTIFACT.compiler.evmVersion}, optimizer {ARTIFACT.compiler.optimizerRuns} runs</dd>
            <dt className="text-subtle">Creation code</dt><dd>{(ARTIFACT.bytecode.length - 2) / 2} bytes (runtime {(ARTIFACT.deployedBytecode.length - 2) / 2})</dd>
            <dt className="text-subtle">keccak256</dt><dd><CopyValue value={BYTECODE_KECCAK} /></dd>
            <dt className="text-subtle">Constructor</dt><dd>none: no arguments, no owner, no admin</dd>
          </dl>
        </Panel>
        <Panel title="2. Artifact validation" aside={<span className={`badge ${selfOk ? 'badge-pass' : 'badge-fail'}`}>{selfOk ? 'Valid' : 'Problem'}</span>}>
          <CheckList checks={self} />
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="3. Wallet and network">
          <div className="grid gap-3 text-[13px]">
            <div className="flex flex-wrap items-center gap-2"><ConnectKitButton />{isConnected && address && <span className="mono text-muted break-all">{address}</span>}</div>
            <div>{!isConnected ? 'Connect a wallet to continue.' : walletOnArc ? <span className="text-success">Wallet is on Arc Testnet ({ARC_ID}).</span> : <span className="text-warn">Wallet is on chain {walletChain}. It must be on Arc Testnet ({ARC_ID}) to deploy.</span>}</div>
            {isConnected && !walletOnArc && <button className="btn w-fit" disabled={switching} onClick={() => void switchToArc()}>{switching ? 'Waiting for the wallet…' : 'Switch wallet to Arc Testnet'}</button>}
          </div>
        </Panel>
        <Panel title="4. Pre-flight" aside={<button className="btn btn-sm" disabled={!isConnected || busy || sending} onClick={() => void runPreflight()}>Check gas and balance</button>}>
          {pre ? <CheckList checks={pre.checks} /> : <p className="text-sm text-muted">Reads the chain ID from the RPC, estimates the gas for this exact bytecode and checks your balance. It sends nothing.</p>}
        </Panel>
      </div>

      <Panel title="5. Deploy">
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn btn-primary" disabled={!canDeploy} onClick={() => void deploy()}><Rocket size={15} />Review and deploy</button>
            {!canDeploy && <span className="text-xs text-subtle">{!isConnected ? 'Connect a wallet.' : !walletOnArc ? 'Switch the wallet to Arc Testnet.' : !selfOk ? 'The artifact validation has a problem.' : !pre ? 'Run the pre-flight first.' : pre.checks.some((c) => c.status === 'fail') ? 'A pre-flight check failed.' : busy || sending ? 'Working…' : ''}</span>}
          </div>
          <PhaseView phase={phase} onRecheck={async (hash) => {
            const out = await waitForReceipt(makeClient(rpc), hash, { timeoutMs: 1 })
            toast[out.kind === 'receipt' ? 'success' : 'info'](out.kind === 'receipt' ? 'The transaction is now confirmed. Use Deployment History to track its address.' : 'Still not confirmed.')
          }} />
        </div>
      </Panel>

      {last && phase.kind !== 'confirmed' && (
        <Panel title="Last confirmed deployment" aside={<button className="btn btn-sm" onClick={() => go('deployments')}>Open history</button>}>
          <div className="grid gap-3 sm:grid-cols-3"><Stat label="Address" value={<CopyValue value={last.address ?? ''} />} /><Stat label="Recorded" value={fmtTime(last.at)} /><Stat label="Code check" value={last.verdict ?? 'not run'} /></div>
        </Panel>
      )}
    </div>
  )
}

function PhaseView({ phase, onRecheck }: { phase: Phase; onRecheck: (hash: Hex) => void | Promise<void> }) {
  if (phase.kind === 'idle') return null
  if (phase.kind === 'awaiting-wallet') return <Notice title="Waiting for your wallet">Approve or reject the request in your wallet. Nothing has been sent yet.</Notice>
  if (phase.kind === 'stopped') return <Notice tone="warn" title="Stopped">{phase.message}</Notice>
  if (phase.kind === 'submitted') return (
    <Notice title="Submitted, waiting for confirmation">
      <div className="grid gap-1">
        <span>Transaction <a className="text-accent hover:underline inline-flex items-center gap-1" href={buildTxExplorerUrl(ARC_ID, phase.hash)} target="_blank" rel="noreferrer noopener">{phase.hash.slice(0, 14)}…<ExternalLink size={12} /></a> is not confirmed yet ({Math.round(phase.elapsedMs / 1000)} s).</span>
        {phase.rpcErrors > 0 && <span className="text-warn">{phase.rpcErrors} RPC error(s) while checking: the public RPC rate-limits. This is not a failure.</span>}
        <span className="text-muted">Nothing is recorded as deployed until a successful receipt with a contract address comes back.</span>
      </div>
    </Notice>
  )
  if (phase.kind === 'unconfirmed') return (
    <Notice tone="warn" title="Not confirmed after 5 minutes">
      <div className="grid gap-2"><span>The transaction was sent but the chain has not confirmed it. It may still confirm. It is <b>not</b> recorded as a deployment.</span>
        <div className="flex flex-wrap gap-2"><a className="btn btn-sm" href={buildTxExplorerUrl(ARC_ID, phase.hash)} target="_blank" rel="noreferrer noopener">View on the explorer<ExternalLink size={12} /></a><button className="btn btn-sm" onClick={() => void onRecheck(phase.hash)}>Check again</button></div></div>
    </Notice>
  )
  if (phase.kind === 'failed') return <Notice tone="warn" title="Deployment failed"><span>{phase.message} <a className="text-accent hover:underline" href={buildTxExplorerUrl(ARC_ID, phase.hash)} target="_blank" rel="noreferrer noopener">View the transaction</a></span></Notice>
  const { record, checks } = phase
  const address = record.address ?? ''
  return (
    <div className="grid gap-4">
      <Notice title="Deployment confirmed onchain">A successful receipt named this contract address. It was recorded in Deployment History.</Notice>
      <div className="grid gap-3 sm:grid-cols-2">
        <Stat label="Contract address" value={<CopyValue value={address} />} />
        <Stat label="Transaction hash" value={<CopyValue value={record.txHash ?? ''} />} />
        <Stat label="Block" value={record.blockNumber ?? 'unknown'} />
        <Stat label="Gas used" value={record.gasUsed ? Number(record.gasUsed).toLocaleString() : 'unknown'} />
      </div>
      <div className="flex flex-wrap gap-2">
        <a className="btn btn-sm" href={buildAddressExplorerUrl(ARC_ID, address)} target="_blank" rel="noreferrer noopener">Contract on the explorer<ExternalLink size={12} /></a>
        <a className="btn btn-sm" href={buildTxExplorerUrl(ARC_ID, record.txHash ?? '')} target="_blank" rel="noreferrer noopener">Transaction on the explorer<ExternalLink size={12} /></a>
        <button className="btn btn-sm" onClick={() => download(`ArcPilotEvaluatorRegistry-${address.slice(0, 10)}.abi.json`, JSON.stringify(ARTIFACT.abi, null, 2))}><Download size={14} />ABI</button>
        <button className="btn btn-sm" onClick={() => download(`ArcPilotEvaluatorRegistry-${address.slice(0, 10)}.deployment.json`, JSON.stringify(deploymentMetadata(record, { checks }), null, 2))}><Download size={14} />Deployment metadata</button>
      </div>
      <div><h3 className="eyebrow mb-2 flex items-center gap-1.5"><ShieldCheck size={14} />Code verification</h3><CheckList checks={checks} /></div>
      <p className="text-xs text-subtle">Source verification on the explorer is a separate step and is not done here. The explorer check above reads its record: "unavailable" means the explorer could not be read, not that the source is unverified.</p>
    </div>
  )
}
