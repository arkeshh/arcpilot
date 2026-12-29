import { useState, type ReactNode } from 'react'
import { Copy, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import type { JobEvent } from '@/chain/erc8183'
import { allowedActions } from '@/engine/jobMachine'
import type { Role } from '@/engine/types'
import { useNav } from '@/nav'
import { buildAddressExplorerUrl, buildTxExplorerUrl, getChain, getUsdc, USDC_DECIMALS } from '@/onchain-facts'
import { formatUsdc } from '@/onchain-money'
import { CopyValue, Dot, Panel, Tabs, fmtRel, fmtUnix } from '@/ui/primitives'
import Lifecycle from './Lifecycle'
import { runLookup, setForm, type LookupSession } from './session'

const ZERO = '0x0000000000000000000000000000000000000000'
type Tab = 'overview' | 'roles' | 'budget' | 'events' | 'raw'

export const addrUrl = (chainId: number | undefined, a: string) => (chainId && getChain(chainId) ? buildAddressExplorerUrl(chainId, a) : undefined)
const txUrl = (chainId: number | undefined, h: string) => (chainId && getChain(chainId) ? buildTxExplorerUrl(chainId, h) : undefined)

export function Addr({ chainId, value }: { chainId?: number; value: string }) {
  const url = addrUrl(chainId, value)
  return (
    <span className="inline-flex items-center gap-2">
      <CopyValue value={value} />
      {url && <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Open in explorer" className="text-subtle hover:text-ink"><ExternalLink size={12} /></a>}
    </span>
  )
}

const argText = (e: JobEvent) => Object.entries(e.args).map(([k, v]) => `${k}=${typeof v === 'bigint' ? v.toString() : String(v)}`).join('  ')
const rawJson = (v: unknown) => JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? x.toString() : x), 2)

function Row({ k, children }: { k: string; children: ReactNode }) {
  return <div className="grid gap-1 sm:grid-cols-[170px_1fr] sm:items-baseline py-2.5 border-b border-line last:border-0"><dt className="text-[13px] text-subtle">{k}</dt><dd className="text-sm min-w-0">{children}</dd></div>
}

function Timeline({ events, chainId }: { events: JobEvent[]; chainId?: number }) {
  if (events.length === 0) return <p className="text-sm text-muted">No events were found in the scanned range.</p>
  return (
    <ol className="relative grid gap-4 pl-5 before:absolute before:left-[5px] before:top-1.5 before:bottom-1.5 before:w-px before:bg-[var(--border)]">
      {events.map((e) => (
        <li key={`${e.txHash}-${e.logIndex}`} className="relative">
          <span className="absolute -left-5 top-1"><Dot tone="info" /></span>
          <div className="text-[13.5px] font-medium">{e.name}</div>
          <div className="text-xs text-subtle">{e.timestamp ? `${fmtRel(new Date(e.timestamp * 1000).toISOString())} · ${fmtUnix(e.timestamp)}` : `block ${e.blockNumber.toString()}`}</div>
          <div className="text-xs mt-0.5">{txUrl(chainId, e.txHash) ? <a className="mono text-accent hover:underline inline-flex items-center gap-1" href={txUrl(chainId, e.txHash)} target="_blank" rel="noopener noreferrer">{e.txHash.slice(0, 10)}…{e.txHash.slice(-6)}<ExternalLink size={10} /></a> : <CopyValue value={e.txHash} />}</div>
        </li>
      ))}
    </ol>
  )
}

export default function JobTabs({ s }: { s: LookupSession }) {
  const go = useNav()
  const [tab, setTab] = useState<Tab>('overview')
  const job = s.job!.job
  const events = s.scan?.events ?? []
  const submitted = [...events].reverse().find((e) => e.name === 'JobSubmitted')
  const closing = [...events].reverse().find((e) => e.name === 'JobCompleted' || e.name === 'JobRejected')
  const usdc = s.chainId ? getUsdc(s.chainId) : undefined
  const isUsdc = !!(s.paymentToken && usdc && s.paymentToken.toLowerCase() === usdc.address.toLowerCase())
  const now = s.job!.blockTimestamp
  const budget = isUsdc ? `${formatUsdc(BigInt(job.budget))} USDC` : `${job.budget} (atomic units)`
  const roleRows: Role[] = ['client', 'provider', 'evaluator', 'stranger']
  const none = (t: string) => <span className="text-subtle">{t}</span>

  const scanFurther = () => {
    const current = Number(s.form.lookback) || 50000
    setForm({ lookback: String(Math.min(current * 10, 5_000_000)) })
    void runLookup()
  }
  const amountEvents = events.filter((e) => ['BudgetSet', 'JobFunded', 'PaymentReleased', 'Refunded', 'EvaluatorFeePaid'].includes(e.name))

  return (
    <div className="grid gap-5">
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'overview', label: 'Overview' }, { id: 'roles', label: 'Roles' }, { id: 'budget', label: 'Budget' }, { id: 'events', label: `Events (${events.length})` }, { id: 'raw', label: 'Raw data' }]} />

      {tab === 'overview' && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="grid gap-5 content-start min-w-0">
            <Panel title="Lifecycle"><Lifecycle current={job.state} events={events} /></Panel>
            <Panel title="Job details">
              <dl>
                <Row k="State"><span className="badge">{job.state}</span></Row>
                <Row k="Evaluator"><Addr chainId={s.chainId} value={job.evaluator} /></Row>
                <Row k="Budget"><span className="mono">{budget}</span></Row>
                <Row k="Expires"><span className="mono">{fmtUnix(job.expiredAt)}</span> <span className="text-subtle">· {job.expiredAt <= now ? 'expired at read time' : 'not yet expired'}</span></Row>
                <Row k="Deliverable commitment">{submitted ? <CopyValue value={String(submitted.args.deliverable)} /> : none('none in scanned range')}</Row>
                <Row k="Attestation reason">{closing ? <CopyValue value={String(closing.args.reason)} /> : none('none in scanned range')}</Row>
                <Row k="Description (untrusted text from the chain)"><span className="text-muted break-words whitespace-pre-wrap">{job.description.slice(0, 500) || '(empty)'}</span></Row>
              </dl>
            </Panel>
          </div>
          <Panel title="Events timeline" aside={<button className="btn btn-ghost btn-sm" onClick={() => setTab('events')}>All events</button>}>
            <Timeline events={events.slice(-6)} chainId={s.chainId} />
            {events.length === 0 && <button className="btn btn-sm mt-3" onClick={scanFurther}>Scan 10 times further back</button>}
          </Panel>
        </div>
      )}

      {tab === 'roles' && (
        <div className="grid gap-5">
          <Panel title="Addresses on this job">
            <dl>
              <Row k="Client"><Addr chainId={s.chainId} value={job.client} /></Row>
              <Row k="Provider">{job.provider === ZERO ? none('not set') : <Addr chainId={s.chainId} value={job.provider} />}</Row>
              <Row k="Evaluator"><Addr chainId={s.chainId} value={job.evaluator} /></Row>
              <Row k="Hook">{job.hook === ZERO ? none('none') : <Addr chainId={s.chainId} value={job.hook} />}</Row>
            </dl>
          </Panel>
          <Panel title="What the local model allows next" aside={<span>Derived from this job's real state</span>}>
            <div className="overflow-x-auto -mx-4 -my-4"><table className="tbl">
              <thead><tr><th>Role</th><th>Actions the draft-spec model accepts now</th></tr></thead>
              <tbody>
                {roleRows.map((r) => {
                  const acts = allowedActions(job, [r], now, { strictExpiry: true })
                  return <tr key={r}><td className="font-medium">{r}</td><td className="text-muted">{acts.length ? acts.join(', ') : <span className="text-subtle">none</span>}</td></tr>
                })}
              </tbody>
            </table></div>
            <div className="flex flex-wrap items-center gap-3 mt-6">
              <button className="btn btn-sm" onClick={() => go('conformance')}>Compare with the contract using eth_call probes</button>
              <span className="text-xs text-subtle">Model output is a prediction from the draft text, not a statement about the deployed contract.</span>
            </div>
          </Panel>
        </div>
      )}

      {tab === 'budget' && (
        <div className="grid gap-5">
          <Panel title="Budget and payment">
            <dl>
              <Row k="Budget"><span className="mono">{budget}</span>{isUsdc && <span className="text-subtle"> · {job.budget} raw, {USDC_DECIMALS} decimals</span>}</Row>
              <Row k="Payment token">{s.paymentToken ? <Addr chainId={s.chainId} value={s.paymentToken} /> : none('not read')}</Row>
              <Row k="Token is USDC on this chain">{isUsdc ? 'Yes (ERC-20 view, 6 decimals)' : s.paymentToken ? 'No, amounts are shown as atomic units' : none('unknown')}</Row>
              <Row k="Expires"><span className="mono">{fmtUnix(job.expiredAt)}</span></Row>
            </dl>
          </Panel>
          <Panel title="Amounts from events">
            {amountEvents.length === 0 ? <p className="text-sm text-muted">No budget or payment events in the scanned range.</p> : (
              <ul className="grid gap-2 text-sm">{amountEvents.map((e) => <li key={`${e.txHash}-${e.logIndex}`} className="flex flex-wrap gap-x-3"><span className="font-medium w-36">{e.name}</span><span className="mono text-xs text-muted break-all">{argText(e)}</span></li>)}</ul>
            )}
          </Panel>
        </div>
      )}

      {tab === 'events' && (
        <Panel title="Events for this job" aside={<span>Blocks {s.scan!.fromBlock.toString()} to {s.scan!.toBlock.toString()} scanned · {events.length} decoded{s.scan!.unrecognized ? ` · ${s.scan!.unrecognized} unrecognized` : ''}</span>}>
          {s.scan!.warnings.length > 0 && <div className="text-xs text-warn mb-3" role="status">{s.scan!.warnings.join(' ')}</div>}
          {events.length === 0 ? (
            <div className="grid gap-2 justify-items-start">
              <p className="text-sm text-muted text-pretty">No events for this job were found in the scanned range. A finished job can be older than the lookback, so its state is read but its history is not shown.</p>
              <button className="btn btn-sm" onClick={scanFurther}>Scan 10 times further back</button>
            </div>
          ) : (
            <div className="overflow-x-auto -mx-4 -my-4">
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
        </Panel>
      )}

      {tab === 'raw' && (
        <Panel
          title="Raw data"
          aside={<button className="btn btn-ghost btn-sm" onClick={() => void navigator.clipboard.writeText(rawJson({ job, events })).then(() => toast.success('Copied'), () => toast.error('Clipboard unavailable'))}><Copy size={13} />Copy JSON</button>}
        >
          <p className="text-xs text-subtle mb-2">Decoded as: {s.job!.layoutLabel}. Read at block {s.job!.blockNumber.toString()}.</p>
          <pre className="mono text-[11.5px] leading-relaxed card-inner p-3 overflow-auto max-h-[520px] whitespace-pre-wrap break-words">{rawJson({ job, events })}</pre>
        </Panel>
      )}
    </div>
  )
}
