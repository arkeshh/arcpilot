import { Fragment, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Search } from 'lucide-react'
import { CONFORMANCE_CASES, runConformance } from '@/engine/conformance'
import { inspectDeployment, makeClient, VERIFIED_IMPLEMENTATIONS } from '@/chain/erc8183'
import { rpcFor } from '@/chain/rpc'
import { Dot, Notice, Panel } from '@/ui/primitives'
import { ARC_REFERENCE_CONTRACT, ARC_TESTNET_ID } from '../inspector/session'
import { MATRIX, STATUS_BADGE, STATUS_LABEL, type MatrixRow, type MatrixStatus } from './matrix'

const ORDER: MatrixStatus[] = ['pass', 'different', 'unsupported', 'not-tested', 'fail']

/** The draft standard against what the Arc reference contract was observed to do, plus a live count of ArcPilot's own model cases. */
export default function MatrixTab() {
  const [status, setStatus] = useState<MatrixStatus | 'all'>('all')
  const [area, setArea] = useState('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Set<string>>(new Set())

  // Is the reference proxy still pointing at the code these rows were checked against? Read-only, runs on demand.
  const drift = useQuery({
    queryKey: ['impl-drift'],
    enabled: false,
    retry: 1,
    queryFn: async () => inspectDeployment(makeClient(rpcFor(ARC_TESTNET_ID) ?? ''), ARC_REFERENCE_CONTRACT as `0x${string}`),
  })

  // Computed now, not stored: if a local model case ever fails, this row turns to Fail.
  const model = useMemo<MatrixRow>(() => {
    const r = runConformance(CONFORMANCE_CASES)
    const failed = r.filter((x) => x.status === 'FAIL').length
    return {
      id: 'M1', area: 'Authorization', draft: `ArcPilot's own state-machine model, ${r.length} cases written from the draft text.`,
      observed: failed === 0 ? `All ${r.length} cases pass under the draft profile.` : `${failed} of ${r.length} cases fail under the draft profile.`,
      status: failed === 0 ? 'pass' : 'fail', evidence: 'Computed now',
      explanation: 'This row is computed in your browser now. It checks ArcPilot against the draft, not the contract. Open "Model cases" to see each case.',
    }
  }, [])
  const rows = [model, ...MATRIX]
  const counts = ORDER.map((s) => [s, rows.filter((r) => r.status === s).length] as const)
  const areas = ['all', ...Array.from(new Set(rows.map((r) => r.area)))]
  const shown = rows.filter((r) => (status === 'all' || r.status === status) && (area === 'all' || r.area === area) && (!q.trim() || `${r.draft} ${r.observed} ${r.explanation} ${r.id}`.toLowerCase().includes(q.trim().toLowerCase())))

  return (
    <div className="grid gap-5">
      <div className="card p-3.5 flex flex-wrap items-center gap-3 text-sm" role="status">
        <Dot tone={drift.data ? (drift.data.recognized ? 'success' : 'danger') : drift.isError ? 'warn' : 'idle'} />
        <span className="min-w-0 flex-1 text-muted [overflow-wrap:anywhere]">
          {drift.data
            ? drift.data.recognized ? 'The Arc Testnet reference proxy still points at the implementation these rows were checked against.' : `The reference proxy now points at ${drift.data.implementation ?? 'a different address'}. These rows describe older code and may no longer apply.`
            : drift.isError ? 'Could not read the proxy (the public RPC may be rate-limiting). Try again.'
            : `These rows were checked against implementation ${Object.keys(VERIFIED_IMPLEMENTATIONS)[0]}. The proxy is upgradeable, so check whether it still points there.`}
        </span>
        <button className="btn btn-sm" disabled={drift.isFetching} onClick={() => void drift.refetch()}>{drift.isFetching ? 'Checking…' : 'Check for upgrade now'}</button>
      </div>
      <section className="grid gap-3 grid-cols-2 md:grid-cols-5" aria-label="Status counts">
        {counts.map(([s, n]) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(status === s ? 'all' : s)} className={`card p-3.5 text-left hover:border-[var(--border-strong)] ${status === s ? '!border-[var(--accent)]' : ''}`}>
            <div className="flex items-center justify-between"><span className="eyebrow">{STATUS_LABEL[s]}</span><span className={`badge ${STATUS_BADGE[s]}`}>{s === 'pass' ? '✓' : s === 'fail' ? '✕' : s === 'different' ? '≠' : s === 'unsupported' ? '–' : '?'}</span></div>
            <div className="display text-2xl font-semibold mt-1 tabular-nums">{n}</div>
          </button>
        ))}
      </section>

      <Panel title="Draft standard versus Arc reference behaviour" aside={<span className="tabular-nums">{shown.length} of {rows.length} rows</span>}>
        <div className="grid gap-3 -mt-1 mb-4 md:grid-cols-[1fr_200px_200px]">
          <div className="relative"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" /><input className="input !pl-8" placeholder="Search requirements" aria-label="Search the matrix" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <select className="input" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as MatrixStatus | 'all')}>
            <option value="all">All statuses</option>
            {ORDER.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          <select className="input" aria-label="Filter by area" value={area} onChange={(e) => setArea(e.target.value)}>{areas.map((a) => <option key={a} value={a}>{a === 'all' ? 'All areas' : a}</option>)}</select>
        </div>
        <div className="overflow-x-auto -mx-4 -mb-4">
          <table className="tbl min-w-[860px]">
            <thead><tr><th className="w-8" /><th>Area</th><th>Draft standard</th><th>Arc reference (observed)</th><th>Status</th><th>Evidence</th></tr></thead>
            <tbody>
              {shown.map((r) => {
                const isOpen = open.has(r.id)
                return (
                  <Fragment key={r.id}>
                    <tr className="cursor-pointer" data-active={isOpen} onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n })}>
                      <td><button type="button" className="text-subtle" aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} explanation for ${r.id}`}>{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button></td>
                      <td className="whitespace-nowrap"><span className="mono text-xs text-subtle mr-2">{r.id}</span>{r.area}</td>
                      <td className="text-muted max-w-[300px]">{r.draft}</td>
                      <td className="max-w-[320px]">{r.observed}</td>
                      <td><span className={`badge ${STATUS_BADGE[r.status]}`}>{STATUS_LABEL[r.status]}</span></td>
                      <td className="text-muted whitespace-nowrap">{r.evidence}</td>
                    </tr>
                    {isOpen && <tr><td /><td colSpan={5} className="text-muted bg-surface-muted"><b className="text-ink-2">Why this matters.</b> {r.explanation}</td></tr>}
                  </Fragment>
                )
              })}
              {shown.length === 0 && <tr><td colSpan={6} className="text-center text-muted py-8">No row matches these filters.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>

      <Notice title="How to read this">
        Pass means the reference did what the draft says. Different means it deviates from the draft text, or the draft is silent and ArcPilot's draft model assumes otherwise. Unsupported means a draft feature is absent. Not tested means it could not be observed. "Source reading" evidence is never counted as a pass. ERC-8183 is a draft and the reference proxy is upgradeable, so these rows describe one deployment on one day. The sources are docs/qa/CONFORMANCE-REPORT.md and docs/qa/TESTNET-LIVE-REPORT.md.
      </Notice>
    </div>
  )
}
