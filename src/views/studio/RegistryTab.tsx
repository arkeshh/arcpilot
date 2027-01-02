import { useEffect, useMemo, useState } from 'react'
import { decodeEventLog, encodeFunctionData, isAddress, type Address, type Hex } from 'viem'
import { arcTestnet } from 'viem/chains'
import { useAccount, useWalletClient } from 'wagmi'
import { toast } from 'sonner'
import { ShieldCheck } from 'lucide-react'
import { verifyDeployment } from '@/chain/bytecode'
import { makeClient } from '@/chain/erc8183'
import { evaluatorIdFor, verifyRegistration, type RegistrationReport } from '@/chain/registry'
import { rpcFor } from '@/chain/rpc'
import { classifySendError, waitForReceipt } from '@/chain/tx'
import { canonicalConfigHash, canonicalMetadataHash, evaluatorSalt } from '@/engine/canonical'
import type { EvaluatorConfig } from '@/engine/types'
import { buildTxExplorerUrl } from '@/onchain-facts'
import { actions, useStore } from '@/store/store'
import { useConfirm } from '@/ui/confirm'
import { CopyValue, Field, Notice, Panel } from '@/ui/primitives'
import { ARC_ID, ARTIFACT, CheckList } from '@/views/deploy/shared'

const TONE: Record<RegistrationReport['status'], string> = { 'registered-current': 'badge-pass', 'registered-deprecated': 'badge-warn', 'not-registered': 'badge-info', mismatch: 'badge-fail', unavailable: 'badge-warn' }
const LABEL: Record<RegistrationReport['status'], string> = { 'registered-current': 'Registered and current', 'registered-deprecated': 'Registered but deprecated', 'not-registered': 'Not registered', mismatch: 'Mismatch', unavailable: 'Unavailable' }

/** Publish the saved version of this evaluator to a registry you deployed, and check what the registry holds. */
export default function RegistryTab({ saved, dirty }: { saved: EvaluatorConfig; dirty: boolean }) {
  const confirm = useConfirm()
  const { address, isConnected, chainId: walletChain } = useAccount()
  const { data: walletClient } = useWalletClient()
  const allDeployments = useStore((s) => s.deployments)
  const deployments = useMemo(() => allDeployments.filter((d) => d.status === 'confirmed' && d.address), [allDeployments])
  const [pick, setPick] = useState('')
  const [manual, setManual] = useState('')
  const [ownerIn, setOwnerIn] = useState('')
  const [canon, setCanon] = useState<{ hash: Hex; json: string; metaHash: Hex; metaJson: string } | null>(null)
  const [report, setReport] = useState<RegistrationReport | null>(null)
  const [registered, setRegistered] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const rpc = rpcFor(ARC_ID) ?? ''
  const salt = useMemo(() => evaluatorSalt(saved.id), [saved.id])
  const registry = (isAddress(manual.trim()) ? manual.trim() : (pick || deployments[0]?.address || '')) as Address
  const owner = (isAddress(ownerIn.trim()) ? ownerIn.trim() : address) as Address | undefined
  const mine = !!address && !!owner && owner.toLowerCase() === address.toLowerCase()

  useEffect(() => {
    let live = true
    void canonicalConfigHash(saved).then(async (c) => {
      const m = await canonicalMetadataHash(saved, c.hash)
      if (live) { setCanon({ hash: c.hash, json: c.json, metaHash: m.hash, metaJson: m.json }); setReport(null); setRegistered(null) }
    })
    return () => { live = false }
  }, [saved])

  const check = async () => {
    if (!canon || !isAddress(registry) || !owner) { toast.error('Choose a registry and connect a wallet (or enter an owner address).'); return }
    setBusy(true)
    setNote(null)
    try {
      const client = makeClient(rpc)
      const id = evaluatorIdFor(owner, salt)
      let version = 0
      try { version = Number(await client.readContract({ address: registry, abi: ARTIFACT.abi, functionName: 'versionOf', args: [id, canon.hash] })) } catch { /* handled by the report below */ }
      const r = await verifyRegistration(client, { chainId: ARC_ID, registry, owner, salt, configHash: canon.hash, version, config: saved })
      setReport(r)
      setRegistered(version > 0 ? version : null)
      if (version === 0 && r.status !== 'unavailable') setNote('This exact configuration hash is not registered by this owner under this salt. If you changed the evaluator since you registered it, the new version needs to be published.')
    } catch { toast.error('The RPC did not answer. Try again in a few seconds.') } finally { setBusy(false) }
  }

  const send = async (kind: 'publish' | 'deprecate', version: number | null) => {
    if (!canon || !address || !walletClient || !isAddress(registry)) return
    setBusy(true)
    try {
      const client = makeClient(rpc)
      const [rpcChain, walletId] = await Promise.all([client.getChainId(), walletClient.getChainId()])
      if (rpcChain !== ARC_ID || walletId !== ARC_ID) { toast.error(`Stopped: the RPC is on chain ${rpcChain} and the wallet on ${walletId}; both must be ${ARC_ID}.`); return }
      const code = await verifyDeployment({ client, chainId: ARC_ID, address: registry, artifact: ARTIFACT, skipExplorer: true })
      if (code.verdict !== 'exact' && code.verdict !== 'same-code-different-metadata') { toast.error('That address does not hold the ArcPilot registry code. Nothing was sent.'); return }
      const data = encodeFunctionData({ abi: ARTIFACT.abi, functionName: kind === 'publish' ? 'publishVersion' : 'deprecateVersion', args: kind === 'publish' ? [salt, canon.hash, canon.metaHash] : [salt, version, `0x${'0'.repeat(64)}`] })
      try { await client.call({ account: address, to: registry, data }) } catch (e) {
        const text = JSON.stringify(e, Object.getOwnPropertyNames(e))
        toast.error(/5ce0877b/.test(text) ? 'This exact configuration is already registered by you under this salt.' : /1b078045/.test(text) ? 'Nothing is registered under your address for this evaluator yet.' : 'The registry would reject this transaction. Nothing was sent.')
        return
      }
      const ok = await confirm({
        title: kind === 'publish' ? 'Register this version onchain?' : `Deprecate registry version ${version}?`,
        confirmLabel: 'Continue to my wallet',
        destructive: kind === 'deprecate',
        body: (
          <div className="grid gap-2 text-[13px]">
            <p>Your wallet will ask you to approve a real transaction on <b>Arc Testnet</b>. Nothing is sent until you approve it there.{kind === 'deprecate' ? ' Deprecation cannot be undone.' : ' A registration cannot be edited or deleted afterwards.'}</p>
            <ul className="grid gap-1 card-inner p-3"><li>Registry: <span className="mono break-all">{registry}</span></li><li>Evaluator: {saved.name}, config version {saved.version}</li><li>Config hash (arcpilot-canon/1): <span className="mono break-all">{canon.hash}</span></li><li>From: <span className="mono break-all">{address}</span></li></ul>
            <p className="text-muted">It records that your address registered this hash at this time. It does not prove you wrote it or that it is good.</p>
          </div>
        ),
      })
      if (!ok) return
      let hash: Hex
      try { hash = await walletClient.sendTransaction({ account: address, chain: arcTestnet, to: registry, data }) } catch (e) { toast.error(classifySendError(e).message); return }
      toast.info('Submitted. Waiting for the chain to confirm…')
      const out = await waitForReceipt(client, hash)
      if (out.kind === 'timeout') { setNote(`Not confirmed after 5 minutes. The transaction ${hash} may still confirm; it was not recorded.`); return }
      const rc = await client.getTransactionReceipt({ hash })
      const published = rc.logs.flatMap((l) => {
        try {
          const d = decodeEventLog({ abi: ARTIFACT.abi, data: l.data, topics: l.topics } as never)
          const args = d.args as unknown as { version?: number }
          return l.address.toLowerCase() === registry.toLowerCase() && d.eventName === 'VersionPublished' ? [Number(args.version)] : []
        } catch { return [] }
      })
      const success = out.receipt.status === 'success'
      actions.addRegistration({ action: kind, status: success ? 'confirmed' : 'failed', chainId: ARC_ID, registry, owner: address, evaluatorId: evaluatorIdFor(address, salt), configId: saved.id, configVersion: saved.version, configHash: canon.hash, registryVersion: kind === 'publish' ? (published[0] ?? null) : version, txHash: hash, blockNumber: out.receipt.blockNumber?.toString() ?? null })
      if (success) { toast.success(kind === 'publish' ? 'Registered onchain' : 'Deprecated onchain'); await check() } else toast.error('The transaction was mined and reverted. It was recorded as failed.')
    } finally { setBusy(false) }
  }

  const canSend = isConnected && walletChain === ARC_ID && !!walletClient && !!canon && isAddress(registry) && !busy && !dirty
  const last = useStore((s) => s.registrations.find((r) => r.configId === saved.id))

  return (
    <div className="grid gap-4">
      <Notice title="What the registry is for">
        An independent, onchain reference for a version of this evaluator: the registry stores only a hash (plus an optional metadata hash) under your address. Anyone can later recompute the hash from the configuration and check it, without trusting ArcPilot or this browser. It never stores rules or evidence.
      </Notice>
      {dirty && <Notice tone="warn" title="You have unsaved changes">Only the saved version is registered. Save first, so the version you register is the one you see in the Versions tab.</Notice>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Registry and owner">
          <div className="grid gap-3">
            <Field label="Registry you deployed or track" hint={deployments.length ? undefined : 'None yet: deploy one in the Contract Deployment Lab or track an address in Deployment History, or paste an address below.'}>
              <select className="input mono" value={pick || deployments[0]?.address || ''} onChange={(e) => setPick(e.target.value)} disabled={deployments.length === 0}>{deployments.length === 0 && <option value="">no registry yet</option>}{deployments.map((d) => <option key={d.id} value={d.address ?? ''}>{d.address} ({d.origin === 'deployed-here' ? 'deployed here' : 'tracked'})</option>)}</select>
            </Field>
            <Field label="Or paste a registry address"><input className="input mono" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="0x…" spellCheck={false} /></Field>
            <Field label="Owner to check" hint={address ? 'Leave empty to use your connected wallet.' : 'Connect a wallet, or enter the owner address to check.'}><input className="input mono" value={ownerIn} onChange={(e) => setOwnerIn(e.target.value)} placeholder={address ?? '0x…'} spellCheck={false} /></Field>
          </div>
        </Panel>
        <Panel title="What would be registered">
          {canon ? (
            <dl className="grid grid-cols-[120px_1fr] gap-y-2.5 text-[13px] items-center">
              <dt className="text-subtle">Canonicalization</dt><dd className="mono">arcpilot-canon/1</dd>
              <dt className="text-subtle">Config hash</dt><dd><CopyValue value={canon.hash} /></dd>
              <dt className="text-subtle">Metadata hash</dt><dd><CopyValue value={canon.metaHash} /></dd>
              <dt className="text-subtle">Salt</dt><dd><CopyValue value={salt} /></dd>
              <dt className="text-subtle">Evaluator ID</dt><dd>{owner ? <CopyValue value={evaluatorIdFor(owner, salt)} /> : <span className="text-subtle">needs an owner</span>}</dd>
            </dl>
          ) : <p className="text-sm text-muted">Computing…</p>}
          {canon && <details className="mt-3"><summary className="cursor-pointer text-sm text-muted">The exact bytes that are hashed</summary><pre className="mono text-[11px] card-inner p-3 mt-2 overflow-auto max-h-48 whitespace-pre-wrap break-all">{canon.json}</pre></details>}
        </Panel>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn" disabled={busy || !canon || !isAddress(registry) || !owner} onClick={() => void check()}><ShieldCheck size={15} />Check registration</button>
        <button className="btn btn-primary" disabled={!canSend || !mine || registered !== null} title={!isConnected ? 'Connect a wallet' : walletChain !== ARC_ID ? 'Switch the wallet to Arc Testnet' : registered !== null ? 'This exact hash is already registered' : ''} onClick={() => void send('publish', null)}>Register this version</button>
        {report && registered !== null && report.status === 'registered-current' && <button className="btn btn-danger" disabled={!canSend || !mine} onClick={() => void send('deprecate', registered)}>Deprecate registry version {registered}</button>}
      </div>
      {note && <Notice tone="warn">{note}</Notice>}
      {report && (
        <Panel title="Registry check" aside={<span className={`badge ${TONE[report.status]}`}>{LABEL[report.status]}</span>}>
          <div className="grid gap-3"><p className="text-sm">{report.headline}</p><CheckList checks={report.checks} /><p className="text-xs text-subtle">{report.proves}</p></div>
        </Panel>
      )}
      {last && <p className="text-xs text-subtle">Last transaction from here for this evaluator: {last.action} ({last.status}), <a className="text-accent hover:underline" href={buildTxExplorerUrl(last.chainId, last.txHash)} target="_blank" rel="noreferrer noopener">{last.txHash.slice(0, 14)}…</a>.</p>}
    </div>
  )
}
