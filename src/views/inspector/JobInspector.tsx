import type { ReactNode } from 'react'
import { ExternalLink, ScanSearch, Search } from 'lucide-react'
import { allowedActions } from '@/engine/jobMachine'
import type { Role } from '@/engine/types'
import { buildAddressExplorerUrl, buildTxExplorerUrl, getChain, getUsdc, TESTNET_ONCHAIN_CHAINS, USDC_DECIMALS } from '@/onchain-facts'
import { formatUsdc } from '@/onchain-money'
import { CopyValue, EmptyState, Field, Notice, PageHeader, fmtUnix } from '@/ui/primitives'
import { useNav } from '@/nav'
import Lifecycle from './Lifecycle'
import { ARC_REFERENCE_CONTRACT, ARC_TESTNET_ID, runLookup, setForm, useSession } from './session'
import type { JobEvent } from '@/chain/erc8183'

const addrUrl = (chainId: number | undefined, a: string) => (chainId && getChain(chainId) ? buildAddressExplorerUrl(chainId, a) : undefined)
const txUrl = (chainId: number | undefined, h: string) => (chainId && getChain(chainId) ? buildTxExplorerUrl(chainId, h) : undefined)

function Addr({ chainId, value }: { chainId?: number; value: string }) {
  const url = addrUrl(chainId, value)
  return (
    <span className="inline-flex items-center gap-2">
      <CopyValue value={value} />
      {url && <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Open in explorer" className="text-subtle hover:text-ink"><ExternalLink size={12} /></a>}
    </span>
  )
}

function argText(e: JobEvent): string {
  return Object.entries(e.args).map(([k, v]) => `${k}=${typeof v === 'bigint' ? v.toString() : String(v)}`).join('  ')
}

export default function JobInspector() {
  const s = useSession()
  const go = useNav()
  const f = s.form
  const chain = f.chainId === 'custom' ? undefined : getChain(f.chainId)
  const job = s.job?.job
  const events = s.scan?.events ?? []
  const submitted = [...events].reverse().find((e) => e.name === 'JobSubmitted')
  const closing = [...events].reverse().find((e) => e.name === 'JobCompleted' || e.name === 'JobRejected')
  const usdc = s.chainId ? getUsdc(s.chainId) : undefined
  const isUsdc = !!(s.paymentToken && usdc && s.paymentToken.toLowerCase() === usdc.address.toLowerCase())

  const roleRows: Role[] = ['client', 'provider', 'evaluator', 'stranger']
  const now = s.job?.blockTimestamp ?? 0

  return (
    <div>
      <PageHeader title="ERC-8183 Job Inspector" subtitle="Read a job straight from a contract. Every value on this page comes from the chain you select, and nothing is guessed or filled in." actions={<span className="badge">READ-ONLY</span>} />

      <form className="card p-4 grid gap-4 mb-6" onSubmit={(e) => { e.preventDefault(); void runLookup() }}>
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
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <Field label="Event lookback (blocks)" hint="Scanned from the chain head backwards in range">
              <input className="input mono" inputMode="numeric" value={f.lookback} onChange={(e) => setForm({ lookback: e.target.value.trim() })} />
            </Field>
          </div>
          <button type="submit" className="btn btn-primary" disabled={s.status === 'loading'}><Search size={16} /> {s.status === 'loading' ? 'Inspecting…' : 'Inspect job'}</button>
          {f.chainId === ARC_TESTNET_ID && (
            <button type="button" className="btn btn-ghost" onClick={() => setForm({ contract: ARC_REFERENCE_CONTRACT })} title="Address from Arc's ERC-8183 tutorial. It is verified on the Arc Testnet explorer, but confirm it against the current docs.">
              Use Arc Testnet reference contract
            </button>
          )}
        </div>
        {chain && <p className="text-xs text-subtle">Reading from {chain.name} (chain {chain.chainId}) via {chain.rpcUrls[0]}.</p>}
      </form>

      {s.status === 'idle' && <EmptyState icon={ScanSearch} title="No job inspected yet" body="Enter a contract address and a job ID. ArcPilot reads the job with getJob and scans recent blocks for its lifecycle events." />}
      {s.status === 'loading' && <div className="card p-6 text-sm text-muted" role="status" aria-live="polite">{s.progress}</div>}
      {s.status === 'error' && <Notice tone="warn" title="Could not read this job">{s.error}</Notice>}

      {s.status === 'done' && job && (
        <div className="grid gap-5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="badge badge-pass">LIVE CHAIN DATA</span>
            <span className="text-xs text-subtle">Read at block {s.job!.blockNumber.toString()} ({fmtUnix(s.job!.blockTimestamp)}) on chain {s.chainId}</span>
          </div>

          <div className="card p-5 grid gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="display text-2xl font-semibold">Job #{job.id}</h2>
              <span className="badge text-sm">{job.state}</span>
            </div>
            <Lifecycle current={job.state} events={events} />
            <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 text-sm">
              {([
                ['Client', <Addr key="c" chainId={s.chainId} value={job.client} />],
                ['Provider', job.provider === '0x0000000000000000000000000000000000000000' ? <span key="p" className="text-subtle">not set</span> : <Addr key="p" chainId={s.chainId} value={job.provider} />],
                ['Evaluator', <Addr key="e" chainId={s.chainId} value={job.evaluator} />],
                ['Hook', job.hook === '0x0000000000000000000000000000000000000000' ? <span key="h" className="text-subtle">none</span> : <Addr key="h" chainId={s.chainId} value={job.hook} />],
                ['Budget', <span key="b" className="mono">{isUsdc ? `${formatUsdc(BigInt(job.budget))} USDC` : `${job.budget} (atomic units)`}<span className="text-subtle"> {isUsdc ? `· ${job.budget} raw, ${USDC_DECIMALS} decimals` : s.paymentToken ? `· payment token ${s.paymentToken}` : ''}</span></span>],
                ['Expires', <span key="x" className="mono">{fmtUnix(job.expiredAt)} <span className="text-subtle">· {job.expiredAt <= now ? 'expired at read time' : 'not yet expired'}</span></span>],
                ['Deliverable commitment', submitted ? <CopyValue key="d" value={String(submitted.args.deliverable)} /> : <span key="d" className="text-subtle">none in scanned range</span>],
                ['Attestation reason', closing ? <CopyValue key="r" value={String(closing.args.reason)} /> : <span key="r" className="text-subtle">none in scanned range</span>],
              ] as Array<[string, ReactNode]>).map(([k, v]) => (
                <div key={k}><dt className="eyebrow">{k}</dt><dd className="mt-1">{v}</dd></div>
              ))}
              <div className="sm:col-span-2"><dt className="eyebrow">Description (untrusted text from the chain)</dt><dd className="mt-1 text-muted break-words whitespace-pre-wrap">{job.description.slice(0, 500) || '(empty)'}</dd></div>
            </dl>
            <p className="text-xs text-subtle">Decoded as: {s.job!.layoutLabel}</p>
          </div>

          <div className="card overflow-hidden">
            <div className="p-4 flex flex-wrap items-center justify-between gap-2 border-b border-line">
              <div className="eyebrow">Events for this job</div>
              <div className="text-xs text-subtle">Blocks {s.scan!.fromBlock.toString()} to {s.scan!.toBlock.toString()} scanned · {events.length} decoded{s.scan!.unrecognized ? ` · ${s.scan!.unrecognized} unrecognized` : ''}</div>
            </div>
            {s.scan!.warnings.length > 0 && <div className="p-3 text-xs text-warn border-b border-line">{s.scan!.warnings.join(' ')}</div>}
            {events.length === 0 ? (
              <div className="p-4 grid gap-2 justify-items-start">
                <p className="text-sm text-muted text-pretty">No events for this job were found in the scanned range. A finished job can be older than the lookback, so its state is read but its history is not shown.</p>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    const current = Number(s.form.lookback) || 50000
                    setForm({ lookback: String(Math.min(current * 10, 5_000_000)) })
                    void runLookup()
                  }}
                >
                  Scan 10 times further back
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="tbl min-w-[720px]">
                  <thead><tr><th>Event</th><th>Arguments</th><th>Block</th><th>Time</th><th>Transaction</th></tr></thead>
                  <tbody>
                    {events.map((e) => (
                      <tr key={`${e.txHash}-${e.logIndex}`}>
                        <td className="font-medium">{e.name}</td>
                        <td className="mono text-xs text-muted break-all max-w-[360px]">{argText(e)}</td>
                        <td className="mono">{e.blockNumber.toString()}</td>
                        <td className="mono text-xs">{e.timestamp ? fmtUnix(e.timestamp) : '—'}</td>
                        <td>{txUrl(s.chainId, e.txHash) ? <a className="inline-flex items-center gap-1 mono text-xs hover:underline" href={txUrl(s.chainId, e.txHash)} target="_blank" rel="noopener noreferrer">{e.txHash.slice(0, 10)}…<ExternalLink size={11} /></a> : <CopyValue value={e.txHash} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card p-4 grid gap-3">
            <div className="eyebrow">What the local model allows next (derived from this job's real state)</div>
            <table className="tbl">
              <thead><tr><th>Role</th><th>Actions the draft-spec model accepts now</th></tr></thead>
              <tbody>
                {roleRows.map((r) => {
                  const acts = allowedActions(job, [r], now, { strictExpiry: true })
                  return <tr key={r}><td className="font-medium">{r}</td><td className="text-muted">{acts.length ? acts.join(', ') : <span className="text-subtle">none</span>}</td></tr>
                })}
              </tbody>
            </table>
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn btn-sm" onClick={() => go('conformance')}>Compare with the contract using eth_call probes</button>
              <span className="text-xs text-subtle">Model output is a prediction from the draft text, not a statement about the deployed contract.</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
