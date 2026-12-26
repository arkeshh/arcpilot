import { useQuery } from '@tanstack/react-query'
import { BookOpen, FileSearch, FlaskConical, GitBranch, PencilRuler, ScanSearch } from 'lucide-react'
import { makeClient } from '@/chain/erc8183'
import { suiteStats } from '@/engine/reports'
import { useNav, type View } from '@/nav'
import { getChain } from '@/onchain-facts'
import { SAMPLE_CONFIG_ID, useStore } from '@/store/store'
import { EmptyState, Notice, PageHeader, SampleBadge, StatusBadge, fmtTime } from '@/ui/primitives'

const ARC_TESTNET = 5042002

function useNetworkStatus() {
  const chain = getChain(ARC_TESTNET)
  return useQuery({
    queryKey: ['arc-testnet-head'],
    enabled: !!chain,
    refetchInterval: 30_000,
    retry: 1,
    queryFn: async () => {
      const c = makeClient(chain!.rpcUrls[0])
      const [id, block] = await Promise.all([c.getChainId(), c.getBlockNumber()])
      return { id, block }
    },
  })
}

export default function Dashboard() {
  const go = useNav()
  const configs = useStore((s) => s.configs)
  const runs = useStore((s) => s.runs)
  const evidence = useStore((s) => s.evidence)
  const inspections = useStore((s) => s.inspections)
  const net = useNetworkStatus()
  const last = runs[0]
  const s = last ? suiteStats(last) : null

  const actionsList: Array<{ view: View; label: string; hint: string; icon: typeof PencilRuler }> = [
    { view: 'studio', label: 'Create evaluator', hint: 'Build rules visually', icon: PencilRuler },
    { view: 'lab', label: 'Start simulation', hint: '12 built-in scenarios', icon: FlaskConical },
    { view: 'inspector', label: 'Inspect a job', hint: 'Read a job from a contract', icon: ScanSearch },
    { view: 'conformance', label: 'Run conformance tests', hint: 'State machine matrix', icon: GitBranch },
    { view: 'evidence', label: 'View evidence', hint: 'Verify and export bundles', icon: FileSearch },
    { view: 'docs', label: 'Open documentation', hint: 'Guides and known gaps', icon: BookOpen },
  ]

  return (
    <div className="grid gap-6">
      <PageHeader
        title="ArcPilot"
        subtitle="Build, test and verify ERC-8183 evaluators on Arc. An independent, open-source workbench for developers."
        actions={
          <div className="flex items-center gap-2 text-sm" role="status">
            <span className={`inline-block size-2 rounded-full ${net.isSuccess ? 'bg-success' : net.isError ? 'bg-danger' : 'bg-subtle'}`} />
            <span className="text-muted">
              {net.isSuccess ? `Arc Testnet connected · block ${net.data.block.toString()}` : net.isError ? 'Arc Testnet RPC unreachable' : 'Checking Arc Testnet…'}
            </span>
          </div>
        }
      />

      <section aria-label="Quick actions" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {actionsList.map(({ view, label, hint, icon: Icon }, i) => (
          <button key={view} onClick={() => go(view)} className={`card p-4 text-left flex items-center gap-4 hover:bg-surface-strong transition-colors min-h-[72px] ${i === 0 ? '!border-[var(--border-strong)]' : ''}`}>
            <Icon size={22} className="text-accent shrink-0" />
            <span><span className="block font-semibold">{label}</span><span className="block text-sm text-muted">{hint}</span></span>
          </button>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5 grid gap-3 content-start">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Test suite status</h2>{s && <StatusBadge status={s.failed === 0 ? 'PASS' : 'FAIL'} />}</div>
          {last && s ? (
            <div className="text-sm text-muted">
              <div className="text-3xl display font-semibold text-ink tabular-nums">{s.passed}/{s.total} <span className="text-base text-muted font-normal">passing</span></div>
              <div className="mt-1">{last.suite} · {fmtTime(last.startedAt)}</div>
              <div>{last.configName} v{last.configVersion}</div>
            </div>
          ) : (
            <p className="text-sm text-muted">The suite has not been run. <button className="underline" onClick={() => go('reports')}>Run it from Reports</button>.</p>
          )}
        </section>

        <section className="card p-5 grid gap-3 content-start">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Saved evaluators</h2><button className="btn btn-ghost btn-sm" onClick={() => go('studio')}>Open Studio</button></div>
          {configs.slice(0, 4).map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="truncate">{c.name}</span>
              <span className="flex items-center gap-2 shrink-0 text-subtle"><span className="mono">v{c.version}</span>{c.rules.length} rules{c.id === SAMPLE_CONFIG_ID && <SampleBadge label="SAMPLE" />}</span>
            </div>
          ))}
        </section>

        <section className="card p-5 grid gap-3 content-start">
          <h2 className="font-semibold">Recent evaluation runs</h2>
          {runs.length === 0 ? <p className="text-sm text-muted">No runs yet.</p> : runs.slice(0, 5).map((r) => {
            const st = suiteStats(r)
            return <div key={r.id} className="flex items-center justify-between gap-3 text-sm"><span className="text-muted">{fmtTime(r.startedAt)}</span><span className="mono">{st.passed}/{st.total}</span></div>
          })}
        </section>

        <section className="card p-5 grid gap-3 content-start">
          <h2 className="font-semibold">Recent evidence bundles</h2>
          {evidence.length === 0 ? <p className="text-sm text-muted">No bundles yet. Generate one from a simulation result.</p> : evidence.slice(0, 5).map((e) => (
            <div key={e.id} className="flex items-center justify-between gap-3 text-sm"><span className="truncate">{e.label}</span>{e.origin === 'sample' ? <SampleBadge label="SAMPLE" /> : <span className="badge">{e.origin.toUpperCase()}</span>}</div>
          ))}
        </section>
      </div>

      <section className="card p-5 grid gap-3">
        <div className="flex flex-wrap items-center gap-3"><h2 className="font-semibold">Recent job inspections</h2><span className="badge badge-pass">LIVE CHAIN DATA</span></div>
        {inspections.length === 0 ? (
          <EmptyState icon={ScanSearch} title="No jobs inspected" body="Inspected jobs appear here with the state they had when you read them. Nothing is shown until you read a job from a real contract." action={<button className="btn" onClick={() => go('inspector')}>Open the Job Inspector</button>} />
        ) : (
          <div className="overflow-x-auto"><table className="tbl min-w-[520px]"><thead><tr><th>When</th><th>Chain</th><th>Contract</th><th>Job</th><th>State then</th></tr></thead>
            <tbody>{inspections.slice(0, 6).map((i) => <tr key={i.id}><td className="text-muted">{fmtTime(i.at)}</td><td className="mono">{i.chainId}</td><td className="mono text-xs">{i.contract.slice(0, 10)}…{i.contract.slice(-6)}</td><td className="mono">#{i.jobId}</td><td>{i.state}</td></tr>)}</tbody></table></div>
        )}
      </section>

      <Notice title="Sample data versus chain data">
        Evaluators and scenarios labelled SAMPLE are demo content generated locally with synthetic addresses and a fixed clock. Anything labelled LIVE CHAIN DATA was read from an RPC node when you asked for it. ArcPilot is an independent community project and is not affiliated with or endorsed by Arc or Circle.
      </Notice>
    </div>
  )
}
