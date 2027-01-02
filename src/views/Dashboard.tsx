import { useEffect, useMemo, useState } from 'react'
import { Activity, CheckCircle2, Sparkles, Circle, FlaskConical, GitCompare, Layers, PencilRuler, Plus, ScanSearch, ShieldCheck, Upload, Vault, XCircle, type LucideIcon } from 'lucide-react'
import { CONFORMANCE_CASES, runConformance } from '@/engine/conformance'
import { verifyEvidence } from '@/engine/evidence'
import { compareRuns, suiteStats } from '@/engine/reports'
import { validateEvaluatorConfig } from '@/engine/schemas'
import { setPending, useNav, type View } from '@/nav'
import { useNetworkStatus } from '@/hooks/useNetworkStatus'
import { loadDemoWorkspace } from '@/store/demo'
import { SAMPLE_CONFIG_ID, useStore } from '@/store/store'
import { useConfirm } from '@/ui/confirm'
import { toast } from 'sonner'
import { Dot, EmptyState, Notice, PageHeader, Panel, SampleBadge, fmtRel, fmtTime, suiteLabel } from '@/ui/primitives'

type Tone = 'success' | 'danger' | 'warn' | 'idle'

function StatCard({ icon: Icon, label, value, sub, tone = 'idle', onClick }: { icon: LucideIcon; label: string; value: string; sub: string; tone?: Tone; onClick: () => void }) {
  const color = tone === 'success' ? 'text-success' : tone === 'danger' ? 'text-danger' : tone === 'warn' ? 'text-warn' : 'text-ink'
  return (
    <button type="button" onClick={onClick} className="card p-4 text-left hover:border-[var(--border-strong)] transition-colors min-h-[104px]">
      <div className="flex items-center gap-2 text-[12.5px] text-muted"><Icon size={15} className="text-subtle" />{label}</div>
      <div className={`display text-2xl font-semibold mt-2 tabular-nums ${color}`}>{value}</div>
      <div className="text-xs text-subtle mt-1 truncate">{sub}</div>
    </button>
  )
}

function HealthRing({ percent }: { percent: number }) {
  const r = 42
  const c = 2 * Math.PI * r
  const color = percent >= 75 ? 'var(--success)' : percent >= 50 ? 'var(--warn)' : 'var(--danger)'
  return (
    <svg viewBox="0 0 100 100" className="size-[108px] shrink-0" role="img" aria-label={`${percent} percent of health checks are green`}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--surface-strong)" strokeWidth="9" />
      <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(c * percent) / 100} ${c}`} transform="rotate(-90 50 50)" />
      <text x="50" y="55" textAnchor="middle" fontSize="20" fontWeight="600" fill="var(--ink)" className="display">{percent}%</text>
    </svg>
  )
}

export default function Dashboard() {
  const go = useNav()
  const confirm = useConfirm()
  const configs = useStore((s) => s.configs)
  const versions = useStore((s) => s.versions)
  const activeId = useStore((s) => s.activeConfigId)
  const runs = useStore((s) => s.runs)
  const baselines = useStore((s) => s.baselines)
  const evidence = useStore((s) => s.evidence)
  const inspections = useStore((s) => s.inspections)
  const net = useNetworkStatus()
  const active = configs.find((c) => c.id === activeId) ?? configs[0]
  const last = runs[0]
  const stats = last ? suiteStats(last) : null

  // Conformance of the local model (draft profile), computed from the real cases.
  const conf = useMemo(() => {
    const r = runConformance(CONFORMANCE_CASES)
    return { total: r.length, passed: r.filter((x) => x.status === 'PASS').length }
  }, [])

  // Regression status of the latest run against its suite baseline.
  const regression = useMemo<{ label: string; sub: string; tone: Tone; ok: boolean | null }>(() => {
    if (!last) return { label: 'No runs', sub: 'Run a suite first', tone: 'idle', ok: null as boolean | null }
    const base = runs.find((r) => r.id === baselines[last.suite])
    if (!base) return { label: 'No baseline', sub: 'Set one in Regression History', tone: 'warn', ok: null }
    if (base.id === last.id) return { label: 'Baseline', sub: 'The latest run is the baseline', tone: 'success', ok: true }
    const rep = compareRuns(base, last)
    return rep.regressions.length === 0
      ? { label: 'No issues', sub: `${rep.fixed.length} fixed since the baseline`, tone: 'success', ok: true }
      : { label: `${rep.regressions.length} regression${rep.regressions.length > 1 ? 's' : ''}`, sub: 'Compared with the baseline', tone: 'danger', ok: false }
  }, [last, runs, baselines])

  // Integrity of every stored evidence bundle, re-verified now.
  const [evOk, setEvOk] = useState<{ ok: number; bad: number } | null>(null)
  useEffect(() => {
    let cancelled = false
    void Promise.all(evidence.map((e) => verifyEvidence(e.bundle))).then((rs) => {
      if (!cancelled) setEvOk({ ok: rs.filter((r) => r.ok).length, bad: rs.filter((r) => !r.ok).length })
    })
    return () => { cancelled = true }
  }, [evidence])

  const validation = active ? validateEvaluatorConfig(active) : { ok: false, issues: [] as string[] }
  const checks: Array<{ label: string; state: 'pass' | 'fail' | 'pending'; detail: string }> = [
    { label: 'Evaluator configured', state: validation.ok ? 'pass' : 'fail', detail: validation.ok ? `${active.name} is valid` : 'The active evaluator has errors' },
    { label: 'Scenarios ready', state: !stats ? 'pending' : stats.failed === 0 ? 'pass' : 'fail', detail: !stats ? 'Not run yet' : `${stats.passed} of ${stats.total} passing` },
    { label: 'Evidence verified', state: evidence.length === 0 ? 'pending' : evOk === null ? 'pending' : evOk.bad === 0 ? 'pass' : 'fail', detail: evidence.length === 0 ? 'No bundles yet' : evOk ? `${evOk.ok} of ${evidence.length} verify` : 'Checking…' },
    { label: 'Regression stable', state: regression.ok === null ? 'pending' : regression.ok ? 'pass' : 'fail', detail: regression.ok === null ? regression.sub : regression.label },
  ]
  const green = checks.filter((c) => c.state === 'pass').length
  const percent = Math.round((green / checks.length) * 100)

  const feed = useMemo(() => {
    const items: Array<{ at: string; text: string; sub: string; view: View }> = []
    for (const c of configs) for (const v of versions[c.id] ?? []) if (v.version > 1) items.push({ at: v.savedAt, text: `${c.name} saved as v${v.version}`, sub: 'Evaluator Studio', view: 'studio' })
    for (const r of runs.slice(0, 8)) { const st = suiteStats(r); items.push({ at: r.startedAt, text: `${suiteLabel(r.suite)}: ${st.passed} of ${st.total} passed`, sub: r.configName, view: 'reports' }) }
    for (const e of evidence.slice(0, 8)) items.push({ at: e.savedAt, text: `Evidence added: ${e.label}`, sub: e.origin, view: 'evidence' })
    for (const i of inspections.slice(0, 8)) items.push({ at: i.at, text: `Inspected job #${i.jobId} (${i.state})`, sub: `chain ${i.chainId}`, view: 'inspector' })
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6)
  }, [configs, versions, runs, evidence, inspections])

  const quick: Array<{ label: string; icon: LucideIcon; run: () => void }> = [
    { label: 'Build evaluator', icon: PencilRuler, run: () => go('studio') },
    { label: 'Run scenarios', icon: FlaskConical, run: () => go('lab') },
    { label: 'Inspect job', icon: ScanSearch, run: () => go('inspector') },
    { label: 'Verify evidence', icon: ShieldCheck, run: () => go('evidence') },
    {
      label: 'Load demo workspace',
      icon: Sparkles,
      run: () => void (async () => {
        const ok = await confirm({ title: 'Load the demo workspace?', confirmLabel: 'Load demo', body: 'Adds labelled SAMPLE data: the sample evaluator (restored if you deleted it), one real run of the standard scenarios set as the baseline, and one evidence bundle from a real evaluation. Nothing is deleted or overwritten and nothing touches a blockchain.' })
        if (!ok) return
        const d = await loadDemoWorkspace()
        toast.success(`Demo loaded: ${d.passed} of ${d.total} scenarios passed${d.restoredSample ? ', sample evaluator restored' : ''}`)
      })(),
    },
  ]

  return (
    <div className="grid gap-5">
      <PageHeader
        title="Overview"
        subtitle="Your developer command center for ERC-8183 evaluator testing on Arc Testnet."
        actions={
          <>
            <button className="btn" onClick={() => { setPending('studio', 'import'); go('studio') }}><Upload size={15} />Import config</button>
            <button className="btn btn-primary" onClick={() => { setPending('studio', 'new'); go('studio') }}><Plus size={15} />New evaluator</button>
          </>
        }
      />

      <section aria-label="Summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Layers} label="Evaluator configs" value={String(configs.length)} sub={`${configs.reduce((n, c) => n + c.rules.length, 0)} rules in total`} onClick={() => go('studio')} />
        <StatCard icon={Activity} label="Scenario results" value={stats ? `${stats.passed}/${stats.total}` : 'Not run'} sub={last ? `${suiteLabel(last.suite)} · ${fmtRel(last.startedAt)}` : 'Run the scenarios to see results'} tone={!stats ? 'idle' : stats.failed === 0 ? 'success' : 'danger'} onClick={() => go('lab')} />
        <StatCard icon={GitCompare} label="Conformance (model)" value={conf.passed === conf.total ? 'Pass' : `${conf.total - conf.passed} failing`} sub={`${conf.passed} of ${conf.total} local cases, draft profile`} tone={conf.passed === conf.total ? 'success' : 'danger'} onClick={() => go('conformance')} />
        <StatCard icon={Vault} label="Regression status" value={regression.label} sub={regression.sub} tone={regression.tone} onClick={() => go('reports')} />
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-5 content-start">
          <Panel title="Recent test activity" aside={<button className="btn btn-ghost btn-sm" onClick={() => go('reports')}>View all</button>}>
            {runs.length === 0 ? (
              <EmptyState icon={FlaskConical} title="No runs yet" body="Run the built-in scenarios to start a history. Every run is saved here in this browser." action={<button className="btn btn-primary" onClick={() => go('lab')}>Open Scenario Lab</button>} />
            ) : (
              <div className="overflow-x-auto -mx-4 -my-4"><table className="tbl min-w-[560px]"><thead><tr><th>When</th><th>Evaluator</th><th>Suite</th><th>Result</th><th>Duration</th></tr></thead>
                <tbody>{runs.slice(0, 6).map((r) => { const st = suiteStats(r); return (
                  <tr key={r.id}><td className="text-muted whitespace-nowrap" title={fmtTime(r.startedAt)}>{fmtRel(r.startedAt)}</td><td className="truncate max-w-[220px]">{r.configName} <span className="mono text-subtle text-xs">v{r.configVersion}</span></td><td className="text-muted">{suiteLabel(r.suite)}</td>
                    <td><span className={`badge ${st.failed === 0 ? 'badge-pass' : 'badge-fail'}`}>{st.failed === 0 ? `${st.passed}/${st.total} passed` : `${st.failed} failed`}</span></td><td className="mono text-muted">{st.durationMs} ms</td></tr>) })}</tbody></table></div>
            )}
          </Panel>

          <Panel title="Quick actions">
            <div className="grid gap-2.5 grid-cols-2 md:grid-cols-4">
              {quick.map((q) => <button key={q.label} className="card-inner p-3.5 flex items-center gap-2.5 text-sm font-medium hover:border-[var(--border-strong)] min-h-[52px]" onClick={q.run}><q.icon size={17} className="text-accent shrink-0" />{q.label}</button>)}
            </div>
          </Panel>

          <Panel title="Recent job inspections" aside={<span className="badge badge-pass">LIVE CHAIN DATA</span>}>
            {inspections.length === 0 ? (
              <EmptyState icon={ScanSearch} title="No jobs inspected" body="Inspected jobs appear here with the state they had when you read them. Nothing is shown until you read a job from a real contract." action={<button className="btn" onClick={() => go('inspector')}>Open the Contract Inspector</button>} />
            ) : (
              <div className="overflow-x-auto -mx-4 -my-4"><table className="tbl min-w-[520px]"><thead><tr><th>When</th><th>Chain</th><th>Contract</th><th>Job</th><th>State then</th></tr></thead>
                <tbody>{inspections.slice(0, 6).map((i) => <tr key={i.id}><td className="text-muted">{fmtRel(i.at)}</td><td className="mono">{i.chainId}</td><td className="mono text-xs">{i.contract.slice(0, 10)}…{i.contract.slice(-6)}</td><td className="mono">#{i.jobId}</td><td>{i.state}</td></tr>)}</tbody></table></div>
            )}
          </Panel>
        </div>

        <div className="grid gap-5 content-start">
          <Panel title="Workspace health" aside={<span>{green} of {checks.length} green</span>}>
            <div className="flex items-center gap-4">
              <HealthRing percent={percent} />
              <ul className="grid gap-2 text-[13px] min-w-0">
                {checks.map((c) => (
                  <li key={c.label} className="flex items-start gap-2 min-w-0">
                    {c.state === 'pass' ? <CheckCircle2 size={15} className="text-success mt-0.5 shrink-0" /> : c.state === 'fail' ? <XCircle size={15} className="text-danger mt-0.5 shrink-0" /> : <Circle size={15} className="text-subtle mt-0.5 shrink-0" />}
                    <span className="min-w-0"><span className="block text-ink-2">{c.label}</span><span className="block text-xs text-subtle truncate">{c.detail}</span></span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="text-xs text-subtle mt-3">Each check is computed from your saved data now. A grey circle means there is nothing to check yet, and it counts as not green.</p>
          </Panel>

          <Panel title="Network">
            <div className="flex items-center gap-2 text-sm" role="status">
              <Dot tone={net.isSuccess ? 'success' : net.isError ? 'danger' : 'idle'} />
              {net.isSuccess ? `Arc Testnet connected · block ${net.data.block.toString()}` : net.isError ? 'Arc Testnet RPC unreachable' : 'Checking Arc Testnet…'}
            </div>
            <p className="text-xs text-subtle mt-2">Read-only. ArcPilot never signs or sends a transaction.</p>
          </Panel>

          <Panel title="Recent changes">
            {feed.length === 0 ? <p className="text-sm text-muted">Changes appear here as you save evaluators, run suites and add evidence.</p> : (
              <ol className="grid gap-3">
                {feed.map((f, i) => (
                  <li key={`${f.at}-${i}`}>
                    <button className="flex gap-2.5 text-left w-full group" onClick={() => go(f.view)}>
                      <span className="mt-1.5"><Dot tone="info" /></span>
                      <span className="min-w-0"><span className="block text-[13px] text-ink-2 group-hover:text-ink truncate">{f.text}</span><span className="block text-xs text-subtle">{f.sub} · {fmtRel(f.at)}</span></span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          <Panel title="Saved evaluators" aside={<button className="btn btn-ghost btn-sm" onClick={() => go('studio')}>Open</button>}>
            <ul className="grid gap-2">
              {configs.slice(0, 4).map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 text-sm"><span className="truncate">{c.name}</span><span className="flex items-center gap-2 shrink-0 text-subtle"><span className="mono text-xs">v{c.version}</span>{c.id === SAMPLE_CONFIG_ID && <SampleBadge label="SAMPLE" />}</span></li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      <Notice title="Sample data versus chain data">
        Evaluators and scenarios labelled SAMPLE are demo content generated locally with synthetic addresses and a fixed clock. Anything labelled LIVE CHAIN DATA was read from an RPC node when you asked for it. ArcPilot is an independent community project and is not affiliated with or endorsed by Arc or Circle.
      </Notice>
    </div>
  )
}
