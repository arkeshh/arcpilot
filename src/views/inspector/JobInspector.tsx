import { useState } from 'react'
import { ExternalLink, FileText, ScanSearch, Search } from 'lucide-react'
import { getChain, TESTNET_ONCHAIN_CHAINS } from '@/onchain-facts'
import { CopyValue, EmptyState, Field, Notice, PageHeader, fmtRel } from '@/ui/primitives'
import JobTabs, { addrUrl } from './JobTabs'
import { ARC_REFERENCE_CONTRACT, ARC_TESTNET_ID, runLookup, setForm, useSession } from './session'

export default function JobInspector() {
  const s = useSession()
  const [advanced, setAdvanced] = useState(false)
  const f = s.form
  const chain = f.chainId === 'custom' ? undefined : getChain(f.chainId)
  const job = s.job?.job
  const contract = s.looked?.contract
  const explorer = contract ? addrUrl(s.chainId, contract) : undefined

  return (
    <div>
      <PageHeader title="Contract Inspector" subtitle="Read a job straight from an ERC-8183 contract. Every value on this page comes from the chain you select, and nothing is guessed or filled in." actions={<span className="badge badge-pass">READ-ONLY</span>} />

      <form className="card p-4 grid gap-4 mb-5" onSubmit={(e) => { e.preventDefault(); void runLookup() }}>
        <div className="grid gap-3 md:grid-cols-[1fr_2fr_1fr]">
          <Field label="Network">
            <select className="input" value={String(f.chainId)} onChange={(e) => setForm({ chainId: e.target.value === 'custom' ? 'custom' : Number(e.target.value) })}>
              {TESTNET_ONCHAIN_CHAINS.map((c) => <option key={c.chainId} value={c.chainId}>{c.name}</option>)}
              <option value="custom">Custom RPC…</option>
            </select>
          </Field>
          <Field label="ERC-8183 contract address">
            <input className="input mono" placeholder="0x…" value={f.contract} onChange={(e) => setForm({ contract: e.target.value.trim() })} spellCheck={false} />
          </Field>
          <Field label="Job ID">
            <input className="input mono" inputMode="numeric" placeholder="1" value={f.jobId} onChange={(e) => setForm({ jobId: e.target.value.trim() })} />
          </Field>
        </div>
        {f.chainId === 'custom' && (
          <Field label="RPC URL" hint="Requests go directly from your browser to this URL.">
            <input className="input mono" placeholder="https://…" value={f.customRpc} onChange={(e) => setForm({ customRpc: e.target.value.trim() })} />
          </Field>
        )}
        {advanced && (
          <div className="w-52">
            <Field label="Event lookback (blocks)" hint="Scanned from the chain head backwards in range">
              <input className="input mono" inputMode="numeric" value={f.lookback} onChange={(e) => setForm({ lookback: e.target.value.trim() })} />
            </Field>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary" disabled={s.status === 'loading'}><Search size={15} /> {s.status === 'loading' ? 'Inspecting…' : 'Inspect job'}</button>
          {f.chainId === ARC_TESTNET_ID && (
            <button type="button" className="btn btn-ghost" onClick={() => setForm({ contract: ARC_REFERENCE_CONTRACT })} title="Address from Arc's ERC-8183 tutorial. It is verified on the Arc Testnet explorer, but confirm it against the current docs.">
              Use Arc Testnet reference contract
            </button>
          )}
          <button type="button" className="btn btn-ghost" aria-expanded={advanced} onClick={() => setAdvanced((a) => !a)}>{advanced ? 'Hide' : 'Show'} scan options</button>
          {chain && <span className="text-xs text-subtle ml-auto hidden md:inline">Reading from {chain.name} (chain {chain.chainId})</span>}
        </div>
      </form>

      {s.status === 'idle' && <EmptyState icon={ScanSearch} title="No job inspected yet" body="Enter a contract address and a job ID. ArcPilot reads the job with getJob and scans recent blocks for its lifecycle events." />}
      {s.status === 'loading' && <div className="card p-6 text-sm text-muted" role="status" aria-live="polite">{s.progress}</div>}
      {s.status === 'error' && <Notice tone="warn" title="Could not read this job">{s.error}</Notice>}

      {s.status === 'done' && job && s.job && (
        <div className="grid gap-5">
          <div className="card p-4 flex flex-wrap items-center gap-4">
            <span className="grid place-items-center size-11 rounded-xl bg-surface-strong border border-line"><FileText size={20} className="text-accent" /></span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5"><h2 className="display text-xl font-semibold">Job #{job.id}</h2><span className="badge badge-info">{job.state}</span><span className="badge badge-pass">LIVE CHAIN DATA</span></div>
              {contract && <div className="mt-1"><CopyValue value={contract} label="Copy contract address" /></div>}
              {s.deployment && (
                <div className="flex flex-wrap items-center gap-2 mt-2" title={s.deployment.note}>
                  <span className={`badge ${s.deployment.recognized ? 'badge-pass' : 'badge-warn'}`}>{s.deployment.recognized ? 'Verified implementation' : s.deployment.isProxy ? 'Unrecognized implementation' : 'Not a proxy'}</span>
                  {s.deployment.detectedProfile && <span className="badge">ABI: {s.deployment.detectedProfile === 'arc-reference' ? 'fund(jobId, optParams)' : 'fund(jobId, expectedBudget, optParams)'}</span>}
                  <span className="text-xs text-subtle max-w-[60ch]">{s.deployment.recognized ? 'Same code the conformance matrix was checked against.' : 'The conformance matrix was not checked against this code.'}</span>
                </div>
              )}
            </div>
            <dl className="ml-auto flex flex-wrap gap-x-8 gap-y-2 text-sm">
              <div><dt className="eyebrow">Network</dt><dd className="mt-0.5">{(s.chainId && getChain(s.chainId)?.name) || `Chain ${s.chainId}`}</dd></div>
              <div><dt className="eyebrow">Fetched</dt><dd className="mt-0.5" title={`Block ${s.job.blockNumber.toString()}`}>{fmtRel(new Date(s.job.blockTimestamp * 1000).toISOString())} <span className="text-subtle mono text-xs">#{s.job.blockNumber.toString()}</span></dd></div>
            </dl>
            {explorer && <a className="btn" href={explorer} target="_blank" rel="noopener noreferrer">View on explorer<ExternalLink size={14} /></a>}
          </div>
          <JobTabs s={s} />
        </div>
      )}
    </div>
  )
}
