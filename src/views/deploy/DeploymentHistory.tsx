import { useState } from 'react'
import { isAddress } from 'viem'
import { Download, ExternalLink, RefreshCw, ScrollText, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { verifyDeployment, type CodeVerdict, type VerifyCheck } from '@/chain/bytecode'
import { makeClient } from '@/chain/erc8183'
import { rpcFor } from '@/chain/rpc'
import { buildAddressExplorerUrl, buildTxExplorerUrl, getChain } from '@/onchain-facts'
import { actions, useStore, type DeploymentRecord } from '@/store/store'
import { useNav } from '@/nav'
import { useConfirm } from '@/ui/confirm'
import { CopyValue, EmptyState, Field, Notice, PageHeader, Panel, download, fmtRel, fmtTime } from '@/ui/primitives'
import { ARC_ID, ARTIFACT, BYTECODE_KECCAK, CheckList, deploymentMetadata } from './shared'

const VERDICT: Record<CodeVerdict, { label: string; tone: string }> = {
  exact: { label: 'Exact match', tone: 'badge-pass' },
  'same-code-different-metadata': { label: 'Same code, other metadata', tone: 'badge-info' },
  mismatch: { label: 'Code mismatch', tone: 'badge-fail' },
  'cannot-verify': { label: 'Cannot verify', tone: 'badge-warn' },
  'no-code': { label: 'No contract', tone: 'badge-fail' },
}

export default function DeploymentHistory() {
  const go = useNav()
  const confirm = useConfirm()
  const deployments = useStore((s) => s.deployments)
  const registrations = useStore((s) => s.registrations)
  const [busy, setBusy] = useState<string | null>(null)
  const [shown, setShown] = useState<{ id: string; checks: VerifyCheck[] } | null>(null)
  const [addr, setAddr] = useState('')
  const [tx, setTx] = useState('')
  const [trackChecks, setTrackChecks] = useState<VerifyCheck[] | null>(null)
  const rpc = rpcFor(ARC_ID) ?? getChain(ARC_ID)?.rpcUrls[0] ?? ''

  const reverify = async (d: DeploymentRecord) => {
    if (!d.address) return
    setBusy(d.id)
    try {
      const v = await verifyDeployment({ client: makeClient(rpc), chainId: d.chainId, address: d.address, artifact: ARTIFACT, txHash: d.origin === 'deployed-here' ? (d.txHash ?? undefined) : undefined })
      actions.updateDeployment(d.id, { verdict: v.verdict, verifiedAt: new Date().toISOString() })
      setShown({ id: d.id, checks: v.checks })
    } catch {
      toast.error('The RPC did not answer. Try again in a few seconds.')
    } finally {
      setBusy(null)
    }
  }

  const track = async () => {
    const a = addr.trim()
    const t = tx.trim()
    if (!isAddress(a)) { toast.error('Enter a valid 0x contract address.'); return }
    if (t && !/^0x[0-9a-fA-F]{64}$/.test(t)) { toast.error('The transaction hash must be 0x followed by 64 hex characters, or left empty.'); return }
    if (deployments.some((d) => d.address?.toLowerCase() === a.toLowerCase())) { toast.info('This address is already in the history.'); return }
    setBusy('track')
    try {
      const v = await verifyDeployment({ client: makeClient(rpc), chainId: ARC_ID, address: a, artifact: ARTIFACT, txHash: t || undefined })
      setTrackChecks(v.checks)
      if (v.verdict === 'exact' || v.verdict === 'same-code-different-metadata') {
        actions.addDeployment({ chainId: ARC_ID, contract: 'ArcPilotEvaluatorRegistry', origin: 'tracked', status: 'confirmed', address: a, txHash: t ? (t) : null, blockNumber: null, deployer: null, gasUsed: null, bytecodeKeccak: BYTECODE_KECCAK, solc: ARTIFACT.compiler.solc, verdict: v.verdict, verifiedAt: new Date().toISOString(), note: 'Added by address. The code passed ArcPilot verification; ArcPilot did not deploy it.' })
        toast.success('Tracked. Its code matches the ArcPilot registry.')
        setAddr(''); setTx('')
      } else toast.error('That address does not hold the ArcPilot registry code, so it was not added.')
    } catch {
      toast.error('The RPC did not answer. Try again in a few seconds.')
    } finally {
      setBusy(null)
    }
  }

  const remove = async (d: DeploymentRecord) => {
    const ok = await confirm({ title: 'Remove this entry from the history?', destructive: true, confirmLabel: 'Remove entry', body: 'Only the record in this browser is removed. The contract and its transactions on Arc Testnet are not affected, and you can track the address again.' })
    if (ok) { actions.removeDeployment(d.id); if (shown?.id === d.id) setShown(null); toast.success('Entry removed') }
  }

  return (
    <div className="grid gap-5">
      <PageHeader title="Deployment History" subtitle="Registry contracts you deployed or track, and the registrations you sent from Evaluator Studio. Everything here is read from a confirmed receipt or a live code check." actions={<button className="btn btn-primary" onClick={() => go('deploy')}>Contract Deployment Lab</button>} />

      {deployments.length === 0 ? (
        <EmptyState icon={ScrollText} title="No deployments yet" body="Deploy the registry from the Contract Deployment Lab, or track an existing registry address below. A deployment only appears here after the chain confirms it." action={<button className="btn btn-primary" onClick={() => go('deploy')}>Open the Deployment Lab</button>} />
      ) : (
        <Panel title="Deployments" aside={<span className="tabular-nums">{deployments.length}</span>}>
          <div className="overflow-x-auto -mx-4 -my-4">
            <table className="tbl min-w-[900px]">
              <thead><tr><th>Status</th><th>Address</th><th>Transaction</th><th>Recorded</th><th>Code check</th><th className="text-right">Actions</th></tr></thead>
              <tbody>
                {deployments.map((d) => (
                  <tr key={d.id}>
                    <td><span className={`badge ${d.status === 'confirmed' ? 'badge-pass' : 'badge-fail'}`}>{d.status === 'confirmed' ? 'Confirmed' : 'Failed'}</span><div className="text-xs text-subtle mt-1">{d.origin === 'deployed-here' ? 'Deployed here' : 'Tracked address'}</div></td>
                    <td>{d.address ? <div className="flex items-center gap-1.5"><CopyValue value={d.address} /><a aria-label="Contract on the explorer" className="text-accent" href={buildAddressExplorerUrl(d.chainId, d.address)} target="_blank" rel="noreferrer noopener"><ExternalLink size={13} /></a></div> : <span className="text-subtle">none (reverted)</span>}</td>
                    <td>{d.txHash ? <div className="flex items-center gap-1.5"><CopyValue value={d.txHash} /><a aria-label="Transaction on the explorer" className="text-accent" href={buildTxExplorerUrl(d.chainId, d.txHash)} target="_blank" rel="noreferrer noopener"><ExternalLink size={13} /></a></div> : <span className="text-subtle">not recorded</span>}{d.blockNumber && <div className="text-xs text-subtle">block {d.blockNumber}</div>}</td>
                    <td title={fmtTime(d.at)}>{fmtRel(d.at)}</td>
                    <td>{d.verdict ? <><span className={`badge ${VERDICT[d.verdict as CodeVerdict]?.tone ?? ''}`}>{VERDICT[d.verdict as CodeVerdict]?.label ?? d.verdict}</span>{d.verifiedAt && <div className="text-xs text-subtle mt-1">checked {fmtRel(d.verifiedAt)}</div>}</> : <span className="text-subtle">not checked</span>}</td>
                    <td>
                      <div className="flex justify-end gap-1.5">
                        {d.address && <button className="btn btn-sm" disabled={busy === d.id} onClick={() => void reverify(d)}><RefreshCw size={13} className={busy === d.id ? 'animate-spin' : ''} />Verify now</button>}
                        {d.address && <button className="btn btn-sm btn-ghost" aria-label="Export the deployment metadata" onClick={() => download(`ArcPilotEvaluatorRegistry-${d.address?.slice(0, 10)}.deployment.json`, JSON.stringify(deploymentMetadata(d, { checks: shown?.id === d.id ? shown.checks : [] }), null, 2))}><Download size={14} /></button>}
                        <button className="btn btn-sm btn-ghost" aria-label="Remove this entry" onClick={() => void remove(d)}><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown && <div className="mt-5 pt-4 border-t border-line"><h3 className="eyebrow mb-3">Verification just run</h3><CheckList checks={shown.checks} /></div>}
        </Panel>
      )}

      <Panel title="Track an existing registry">
        <div className="grid gap-3">
          <p className="text-sm text-muted">Paste the address of an ArcPilotEvaluatorRegistry on Arc Testnet. It is added only if its code passes verification (the executable code must match the build in this app). Adding an address does not make ArcPilot the deployer.</p>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Registry address"><input className="input mono" value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="0x…" spellCheck={false} /></Field>
            <Field label="Deployment transaction (optional)" hint="Adds the strongest check: the transaction input must equal the creation code."><input className="input mono" value={tx} onChange={(e) => setTx(e.target.value)} placeholder="0x… (64 hex characters)" spellCheck={false} /></Field>
          </div>
          <div><button className="btn btn-primary" disabled={busy === 'track' || !addr.trim()} onClick={() => void track()}>{busy === 'track' ? 'Checking…' : 'Verify and track'}</button></div>
          {trackChecks && <div className="pt-3 border-t border-line"><CheckList checks={trackChecks} /></div>}
        </div>
      </Panel>

      <Panel title="Registrations sent from Evaluator Studio" aside={<span className="tabular-nums">{registrations.length}</span>}>
        {registrations.length === 0 ? <p className="text-sm text-muted">None yet. Publishing a version from the Registry tab in Evaluator Studio records it here, but only after the chain confirms it.</p> : (
          <div className="overflow-x-auto -mx-4 -my-4">
            <table className="tbl min-w-[760px]">
              <thead><tr><th>Action</th><th>Evaluator config</th><th>Registry version</th><th>Transaction</th><th>Recorded</th></tr></thead>
              <tbody>
                {registrations.map((r) => (
                  <tr key={r.id}>
                    <td><span className={`badge ${r.status === 'confirmed' ? 'badge-pass' : 'badge-fail'}`}>{r.action === 'publish' ? 'Published' : 'Deprecated'}{r.status === 'failed' ? ' (failed)' : ''}</span></td>
                    <td>{r.configId} <span className="text-subtle">v{r.configVersion}</span></td>
                    <td>{r.registryVersion ?? 'n/a'}</td>
                    <td><div className="flex items-center gap-1.5"><CopyValue value={r.txHash} /><a aria-label="Transaction on the explorer" className="text-accent" href={buildTxExplorerUrl(r.chainId, r.txHash)} target="_blank" rel="noreferrer noopener"><ExternalLink size={13} /></a></div></td>
                    <td title={fmtTime(r.at)}>{fmtRel(r.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Notice>The history is stored only in this browser. A confirmed record means the chain returned a successful receipt with this address. It does not say who wrote the source, and "Exact match" means the code equals this app's build, not that the source has been verified on the explorer.</Notice>
    </div>
  )
}
