import { useMemo, useState } from 'react'
import { Download, Flag, History, Play } from 'lucide-react'
import { toast } from 'sonner'
import { compareRuns, diffConfigs, suiteStats, toJUnit, toMarkdown } from '@/engine/reports'
import { BUILTIN_SCENARIOS } from '@/engine/scenarios'
import { runSuite } from '@/engine/simulate'
import type { SuiteRun } from '@/engine/types'
import { usePending } from '@/nav'
import { actions, useStore } from '@/store/store'
import { useConfirm } from '@/ui/confirm'
import { Dot, EmptyState, PageHeader, Panel, Stat, StatusBadge, download, fmtRel, fmtTime, suiteLabel } from '@/ui/primitives'

/** The internal suite name is also the baseline key. Keep it stable. */
const SUITE = 'Simulation Lab: all tests'

type ResultFilter = 'all' | 'failing' | 'regressed'

export default function Reports() {
  const confirm = useConfirm()
  const runs = useStore((s) => s.runs)
  const baselines = useStore((s) => s.baselines)
  const versions = useStore((s) => s.versions)
  const configs = useStore((s) => s.configs)
  const custom = useStore((s) => s.customTests)
  const activeId = useStore((s) => s.activeConfigId)
  const [selId, setSelId] = useState<string | undefined>()
  const [cmpId, setCmpId] = useState('')
  const [suiteFilter, setSuiteFilter] = useState('all')
  const [resultFilter, setResultFilter] = useState<ResultFilter>('all')
  const [busy, setBusy] = useState(false)
  usePending('reports', setSelId)

  const info = useMemo(() => {
    const m = new Map<string, { failed: number; regressions: number }>()
    for (const r of runs) {
      const base = runs.find((x) => x.id === baselines[r.suite])
      m.set(r.id, { failed: suiteStats(r).failed, regressions: base && base.id !== r.id ? compareRuns(base, r).regressions.length : 0 })
    }
    return m
  }, [runs, baselines])

  const suites = Array.from(new Set(runs.map((r) => r.suite)))
  const shown = runs.filter((r) => (suiteFilter === 'all' || r.suite === suiteFilter) && (resultFilter === 'all' || (resultFilter === 'failing' ? (info.get(r.id)?.failed ?? 0) > 0 : (info.get(r.id)?.regressions ?? 0) > 0)))
  const run = runs.find((r) => r.id === selId) ?? shown[0] ?? runs[0]
  const stats = run ? suiteStats(run) : null
  const baseline = run ? runs.find((r) => r.id === baselines[run.suite]) : undefined
  const other: SuiteRun | undefined = run ? (cmpId ? runs.find((r) => r.id === cmpId) : baseline) : undefined
  const comparable = other && other.id !== run?.id ? other : undefined
  const reg = run && comparable ? compareRuns(comparable, run) : null
  const trend = run ? runs.filter((r) => r.suite === run.suite).reverse().slice(-20) : []
  const nameOf = (id: string) => run?.results.find((r) => r.testId === id)?.testName ?? comparable?.results.find((r) => r.testId === id)?.testName ?? id
  const failureOf = (id: string) => run?.results.find((r) => r.testId === id)?.failureReason

  const snapshot = (r: SuiteRun) => versions[r.configId]?.find((v) => v.version === r.configVersion)?.config
  const configDiff = useMemo(() => {
    if (!run || !comparable || comparable.configHash === run.configHash) return null
    if (comparable.configId !== run.configId) return { sameEvaluator: false as const, entries: [] }
    const a = snapshot(comparable)
    const b = snapshot(run)
    return { sameEvaluator: true as const, entries: a && b ? diffConfigs(a, b) : null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, comparable, versions])

  const runNow = async () => {
    setBusy(true)
    const cfg = configs.find((c) => c.id === activeId) ?? configs[0]
    const r = await runSuite(SUITE, [...BUILTIN_SCENARIOS, ...custom], cfg)
    actions.addRun(r)
    setSelId(r.id)
    setBusy(false)
    toast.success(`Suite finished: ${suiteStats(r).passed}/${suiteStats(r).total} passed`)
  }

  const clear = async () => {
    if (await confirm({ title: 'Clear all stored runs and baselines?', body: 'The whole Regression History is removed from this browser. Exported files are not affected.', confirmLabel: 'Clear history', destructive: true })) {
      actions.clearRuns()
      toast.success('History cleared')
    }
  }

  return (
    <div>
      <PageHeader
        title="Regression History"
        subtitle="Every run is stored locally. Mark a run as the baseline and later runs are compared against it, test by test."
        actions={
          <>
            {runs.length > 0 && <button className="btn btn-danger" onClick={() => void clear()}>Clear history</button>}
            <button className="btn btn-primary" disabled={busy} onClick={() => void runNow()}><Play size={15} /> {busy ? 'Running…' : 'Run suite now'}</button>
          </>
        }
      />

      {!run || !stats ? (
        <EmptyState icon={History} title="No runs recorded yet" body="Run the suite to record real results. Charts and comparisons only appear once there are runs to show." action={<button className="btn btn-primary" onClick={() => void runNow()}>Run suite now</button>} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
          <aside className="grid gap-3 content-start" aria-label="Run timeline">
            <div className="grid grid-cols-2 gap-2">
              <select className="input" aria-label="Filter by suite" value={suiteFilter} onChange={(e) => setSuiteFilter(e.target.value)}><option value="all">All suites</option>{suites.map((s) => <option key={s} value={s}>{suiteLabel(s)}</option>)}</select>
              <select className="input" aria-label="Filter by result" value={resultFilter} onChange={(e) => setResultFilter(e.target.value as ResultFilter)}><option value="all">Any result</option><option value="failing">With failures</option><option value="regressed">Regressed</option></select>
            </div>
            <div className="text-xs text-subtle px-1">{shown.length} of {runs.length} runs</div>
            <ol className="relative grid gap-1.5 max-h-[680px] overflow-auto pl-1" aria-label="Runs">
              {shown.map((r) => {
                const s = suiteStats(r)
                const i = info.get(r.id)
                return (
                  <li key={r.id}>
                    <button onClick={() => { setSelId(r.id); setCmpId('') }} aria-current={r.id === run.id} className={`card p-3 text-left w-full ${r.id === run.id ? '!border-[var(--accent)] bg-surface-strong' : 'hover:bg-surface-strong'}`}>
                      <div className="flex items-center gap-2"><Dot tone={s.failed === 0 ? 'success' : 'danger'} /><span className="text-[13.5px] font-medium">{s.passed}/{s.total} passed</span><span className="text-xs text-subtle ml-auto" title={fmtTime(r.startedAt)}>{fmtRel(r.startedAt)}</span></div>
                      <div className="text-xs text-subtle mt-1 truncate">{suiteLabel(r.suite)} · {r.configName} v{r.configVersion}</div>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {baselines[r.suite] === r.id && <span className="badge badge-info">BASELINE</span>}
                        {(i?.regressions ?? 0) > 0 && <span className="badge badge-fail">{i!.regressions} regression{i!.regressions > 1 ? 's' : ''}</span>}
                      </div>
                    </button>
                  </li>
                )
              })}
              {shown.length === 0 && <li className="text-sm text-muted px-1 py-4 text-center">No run matches these filters.</li>}
            </ol>
          </aside>

          <div className="grid gap-5 content-start min-w-0">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <Stat label="Total tests" value={stats.total} />
              <Stat label="Passed" value={stats.passed} tone="success" />
              <Stat label="Failed" value={stats.failed} tone={stats.failed ? 'danger' : undefined} />
              <Stat label="Pass rate" value={`${(stats.passRate * 100).toFixed(0)}%`} />
              <Stat label="Duration" value={`${stats.durationMs} ms`} />
            </div>

            <Panel
              title={`${suiteLabel(run.suite)} · ${fmtTime(run.startedAt)}`}
              aside={
                <>
                  <button className="btn btn-sm" onClick={() => { actions.setBaseline(run.suite, run.id); setCmpId(''); toast.success('Baseline set') }} disabled={baselines[run.suite] === run.id}><Flag size={13} /> {baselines[run.suite] === run.id ? 'Is baseline' : 'Set as baseline'}</button>
                  <button className="btn btn-sm" onClick={() => download('arcpilot-run.json', JSON.stringify(run, null, 2))}><Download size={13} /> JSON</button>
                  <button className="btn btn-sm" onClick={() => download('arcpilot-junit.xml', toJUnit(run), 'application/xml')}><Download size={13} /> JUnit</button>
                  <button className="btn btn-sm" onClick={() => download('arcpilot-report.md', toMarkdown(run, reg ?? undefined), 'text/markdown')}><Download size={13} /> Markdown</button>
                </>
              }
            >
              <div className="text-sm text-muted mb-4">{run.configName} v{run.configVersion}</div>
              {trend.length > 1 && (
                <div className="mb-5">
                  <div className="eyebrow mb-2">Pass rate over the last {trend.length} runs of this suite</div>
                  <div className="flex items-end gap-1.5 h-16" role="img" aria-label={`Pass rates: ${trend.map((t) => `${(suiteStats(t).passRate * 100).toFixed(0)}%`).join(', ')}`}>
                    {trend.map((t) => {
                      const p = suiteStats(t).passRate
                      return <button key={t.id} title={`${fmtTime(t.startedAt)}: ${(p * 100).toFixed(0)}%`} onClick={() => { setSelId(t.id); setCmpId('') }} className="flex-1 min-w-[6px] rounded-sm" style={{ height: `${Math.max(6, p * 100)}%`, background: p === 1 ? 'var(--success)' : 'var(--danger)', opacity: t.id === run.id ? 1 : 0.45 }} />
                    })}
                  </div>
                </div>
              )}

              <div className="card-inner p-3.5 grid gap-3 text-sm min-w-0 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="eyebrow">Compare this run with</span>
                  <select className="input !w-auto max-w-full min-w-0 text-ellipsis" aria-label="Run to compare with" value={cmpId} onChange={(e) => setCmpId(e.target.value)}>
                    <option value="">{baseline && baseline.id !== run.id ? `Baseline (${fmtRel(baseline.startedAt)})` : 'Baseline (this run is the baseline or none is set)'}</option>
                    {runs.filter((r) => r.id !== run.id).map((r) => <option key={r.id} value={r.id}>{fmtTime(r.startedAt)} · {suiteStats(r).passed}/{suiteStats(r).total} · v{r.configVersion}</option>)}
                  </select>
                </div>
                {reg && comparable ? (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <span className={`badge ${reg.regressions.length ? 'badge-fail' : 'badge-pass'}`}>{reg.regressions.length} regression(s)</span>
                      <span className="badge badge-pass">{reg.fixed.length} fixed</span>
                      <span className="badge">{reg.stillFailing.length} still failing</span>
                      <span className="badge">{reg.newTests.length} new</span>
                      <span className="badge">{reg.removedTests.length} removed</span>
                      <span className="badge">{reg.unchanged} unchanged</span>
                    </div>
                    {reg.regressions.length > 0 && (
                      <div><div className="font-medium text-danger mb-1">Regressed since {fmtTime(comparable.startedAt)}</div>
                        <ul className="grid gap-1 text-muted">{reg.regressions.map((id) => <li key={id}><b className="text-ink-2">{nameOf(id)}</b>{failureOf(id) ? `: ${failureOf(id)}` : ''}</li>)}</ul></div>
                    )}
                    {reg.fixed.length > 0 && <div><div className="font-medium text-success mb-1">Fixed</div><ul className="text-muted">{reg.fixed.map((id) => <li key={id}>{nameOf(id)}</li>)}</ul></div>}
                    <div>
                      <div className="font-medium mb-1">What changed in the evaluator</div>
                      {comparable.configHash === run.configHash ? <p className="text-muted">Same evaluator configuration (hash unchanged). Any difference in results comes from the scenarios, not the rules.</p>
                        : configDiff && !configDiff.sameEvaluator ? <p className="text-muted">These runs used different evaluators ({comparable.configName} and {run.configName}), so rule-level changes are not compared.</p>
                        : configDiff?.entries ? (
                          <ul className="grid gap-1 text-muted">
                            <li>Version v{comparable.configVersion} to v{run.configVersion}.</li>
                            {configDiff.entries.length === 0 && <li>The rule hash changed but no rule differs in type, label or configuration (name or description edit).</li>}
                            {configDiff.entries.map((d) => <li key={d.ruleId}><span className={`badge mr-2 ${d.kind === 'added' ? 'badge-pass' : d.kind === 'removed' ? 'badge-fail' : 'badge-warn'}`}>{d.kind.toUpperCase()}</span><span className="mono text-xs">{d.ruleId}</span> {d.label}</li>)}
                          </ul>
                        ) : <p className="text-muted">The saved versions needed for a rule-level comparison are no longer stored. The configuration hash differs (v{comparable.configVersion} to v{run.configVersion}).</p>}
                    </div>
                  </>
                ) : (
                  <p className="text-subtle">{baselines[run.suite] === run.id ? 'This run is the baseline for its suite.' : baselines[run.suite] ? 'Select a run to compare with.' : 'No baseline is set for this suite yet. Set one to start tracking regressions.'}</p>
                )}
              </div>
            </Panel>

            <Panel title={`Test results (${run.results.length})`}>
              <div className="overflow-x-auto -mx-4 -my-4">
                <table className="tbl min-w-[640px]">
                  <thead><tr><th>Test</th><th>Result</th><th>Expected</th><th>Actual</th><th>Time</th></tr></thead>
                  <tbody>
                    {run.results.map((r) => (
                      <tr key={r.testId}>
                        <td><div className="font-medium">{r.testName}</div>{r.failureReason && <div className="text-xs text-danger mt-0.5">{r.failureReason}</div>}</td>
                        <td><StatusBadge status={r.status} /></td>
                        <td className="text-muted">{r.expected.outcome} / {r.expected.finalState}</td>
                        <td className="text-muted">{r.actual.outcome} / {r.actual.finalState}</td>
                        <td className="mono text-xs">{r.durationMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
  )
}
