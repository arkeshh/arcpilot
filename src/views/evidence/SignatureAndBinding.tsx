import { useEffect, useState } from 'react'
import { FileSignature, Link2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAccount, useSignMessage } from 'wagmi'
import { attachSignature, bindEvidenceToJob, evidenceSigningMessage, type BindingCheck, type BindingStatus, type VerificationReport } from '@/engine/evidence'
import type { EvidenceBundle } from '@/engine/types'
import { useNav } from '@/nav'
import { actions, getState } from '@/store/store'
import { CopyValue, Notice } from '@/ui/primitives'
import { getChain } from '@/onchain-facts'
import { runLookup, setForm, useSession } from '../inspector/session'

const TONE: Record<BindingStatus, string> = { pass: 'badge badge-pass', warn: 'badge badge-warn', fail: 'badge badge-fail' }
const LABEL: Record<BindingStatus, string> = { pass: 'MATCH', warn: 'UNCONFIRMED', fail: 'MISMATCH' }

/** Sign a bundle with the connected wallet, and compare it with the job currently loaded in the Job Inspector. */
export default function SignatureAndBinding({ id, bundle, ver, onChecks }: { id: string; bundle: EvidenceBundle; ver: VerificationReport | null; onChecks?: (c: BindingCheck[] | null) => void }) {
  const nav = useNav()
  const session = useSession()
  const { address, isConnected } = useAccount()
  const { signMessageAsync, isPending } = useSignMessage()
  const [err, setErr] = useState<string | null>(null)

  const sign = async () => {
    if (!address) return
    setErr(null)
    try {
      // The wallet shows this exact text. It contains the integrity hash and the run ID, nothing else.
      const signature = await signMessageAsync({ message: evidenceSigningMessage(bundle) })
      actions.replaceEvidenceBundle(id, attachSignature(bundle, address, signature))
      toast.success('Signed. The signature was added to this bundle.')
    } catch (e) {
      setErr(e instanceof Error ? e.message.split('\n')[0] : 'Signing was cancelled')
    }
  }

  const sig = ver?.signature
  const facts =
    session.status === 'done' && session.job && session.chainId && session.looked
      ? {
          chainId: session.chainId,
          contract: session.looked.contract,
          jobId: session.looked.jobId,
          state: session.job.job.state,
          evaluator: session.job.job.evaluator,
          events: (session.scan?.events ?? []).map((e) => ({ name: e.name, args: e.args })),
        }
      : null
  const checks = facts ? bindEvidenceToJob(bundle, facts, sig) : []
  const checksKey = checks.map((c) => `${c.label}|${c.status}|${c.detail}`).join('\n')
  useEffect(() => { onChecks?.(checksKey ? checks : null) }, [checksKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // One click: read the job the bundle itself names, so nobody has to copy a contract address and job ID by hand.
  const bundleChain = bundle.chainId && getChain(bundle.chainId) ? bundle.chainId : undefined
  const canFetch = !!(bundleChain && bundle.contractAddress && /^\d+$/.test(bundle.jobId))
  const fetchOwnJob = () => {
    setForm({ chainId: bundleChain!, contract: bundle.contractAddress!, jobId: bundle.jobId, lookback: String(getState().settings.eventLookback) })
    void runLookup()
  }
  const FetchButton = (
    <button className="btn btn-sm btn-primary" disabled={!canFetch || session.status === 'loading'} onClick={fetchOwnJob}>
      {session.status === 'loading' ? 'Reading the chain…' : `Fetch job ${bundle.jobId} from the chain`}
    </button>
  )

  return (
    <div className="grid gap-4">
      <div className="card p-4 grid gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <FileSignature size={18} className="text-muted" />
          <h3 className="display font-semibold">Signature</h3>
          {sig && <span className={sig.present ? (sig.valid ? 'badge badge-pass' : 'badge badge-fail') : 'badge'}>{sig.present ? (sig.valid ? 'SIGNED' : 'INVALID') : 'UNSIGNED'}</span>}
        </div>
        <p className="text-sm text-muted text-pretty">{sig?.reason}</p>
        {sig?.present && sig.signer && <div className="text-sm flex flex-wrap gap-x-3">Signer <CopyValue value={sig.signer} /></div>}
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-sm" disabled={!isConnected || isPending || !!bundle.signature} onClick={() => void sign()}>
            {isPending ? 'Waiting for wallet…' : bundle.signature ? 'Already signed' : 'Sign with connected wallet'}
          </button>
          {!isConnected && <span className="text-xs text-subtle">Connect a wallet in the header to sign. The wallet shows the exact message and sends nothing onchain.</span>}
        </div>
        {err && <p className="text-sm text-warn">{err}</p>}
        <p className="text-xs text-subtle text-pretty">A signature shows that the holder of one key approved this exact bundle. It does not say who owns the key. It is most useful when the signer is the job's evaluator address.</p>
      </div>

      <div className="card p-4 grid gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Link2 size={18} className="text-muted" />
          <h3 className="display font-semibold">Compare with an onchain job</h3>
          {facts && <span className="badge badge-pass">LIVE CHAIN DATA</span>}
        </div>
        {!facts ? (
          <div className="grid gap-2 justify-items-start">
            <p className="text-sm text-muted text-pretty">Fetch the job this bundle names, or inspect any job in the Contract Inspector. This panel then compares the bundle with that job's chain, contract, state, deliverable commitment, recorded reason and evaluator.</p>
            <div className="flex flex-wrap items-center gap-2">
              {FetchButton}
              <button className="btn btn-sm" onClick={() => nav('inspector')}>Open the Contract Inspector</button>
            </div>
            {!canFetch && <p className="text-xs text-subtle text-pretty">This bundle does not name a registered chain, a contract and a numeric job ID, so there is nothing to fetch. Bundles generated from sample scenarios are not tied to a chain. Open the Contract Inspector to compare it with a job you choose.</p>}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-muted">Compared with job {facts.jobId} at {facts.contract} (state {facts.state}).</p>
              {canFetch && facts.jobId !== bundle.jobId && FetchButton}
            </div>
            <div className="grid gap-2">
              {checks.map((c) => (
                <div key={c.id} className="card-inner p-3 text-sm grid gap-1">
                  <div className="flex flex-wrap items-center gap-2"><b>{c.label}</b><span className={TONE[c.status]}>{LABEL[c.status]}</span></div>
                  <div className="text-muted text-pretty">{c.detail}</div>
                </div>
              ))}
            </div>
            {checks.some((c) => c.status === 'fail') ? (
              <Notice tone="warn" title="This bundle contradicts the chain">At least one check is a mismatch. Do not treat this bundle as evidence for that job.</Notice>
            ) : (
              <p className="text-xs text-subtle text-pretty">No mismatch found. UNCONFIRMED means the chain cannot confirm it, which is not the same as a mismatch.</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
