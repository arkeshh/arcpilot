import { useState } from 'react'
import { BarChart3, Download, Flag, Play } from 'lucide-react'
import { toast } from 'sonner'
import { compareRuns, suiteStats, toJUnit, toMarkdown } from '@/engine/reports'
import { BUILTIN_SCENARIOS } from '@/engine/scenarios'
import { runSuite } from '@/engine/simulate'
import { actions, useStore } from '@/store/store'
import { EmptyState, PageHeader, Stat, StatusBadge, download, fmtTime } from '@/ui/primitives'

const SUITE = 'Simulation Lab: all tests'

export default function Reports() {
  const runs = useStore((s) => s.runs)
  const baselines = useStore((s) => s.baselines)
  const configs = useStore((s) => s.configs)
  const custom = useStore((s) => s.customTests)
  const activeId = useStore((s) => s.activeConfigId)
  const [selId, setSelId] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const run = runs.find((r) => r.id === selId) ?? runs[0]
  const baseline = run ? runs.find((r) => r.id === baselines[run.suite]) : undefined
  const reg = run && baseline && baseline.id !== run.id ? compareRuns(baseline, run) : null
  const stats = run ? suiteStats(run) : null
  const trend = runs.filter((r) => r.suite === run?.suite).reverse().slice(-20)
  const nameOf = (id: string) => run?.results.find((r) => r.testId === id)?.testName ?? id

  const runNow = async () => {
    setBusy(true)
    const cfg = configs.find((c) => c.id === activeId) ?? configs[0]
    const r = await runSuite(SUITE, [...BUILTIN_SCENARIOS, ...custom], cfg)
    actions.addRun(r)
    setSelId(r.id)
    setBusy(false)
    toast.success(`Suite finished: ${suiteStats(r).passed}/${suiteStats(r).total} passed`)
  }

  return (
    <div>
      <PageHeader
        title="Test Reports and Regression Testing"
        subtitle="Every run is stored locally. Mark a run as the baseline and later runs are compared against it, test by test."
        actions={<button className="btn btn-primary" disabled={busy} onClick={() => void runNow()}><Play size={16} /> Run suite now</button>}
      />

      {!run || !stats ? (
        <EmptyState icon={BarChart3} title="No runs recorded yet" body="Run the suite to record real results. Charts and comparisons only appear once there are runs to show." action={<button className="btn btn-primary" onClick={() => void runNow()}>Run suite now</button>} />
      ) : (
        <div className="grid gap-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Stat label="Total tests" value={stats.total} />
            <Stat label="Passed" value={stats.passed} tone="success" />
            <Stat label="Failed" value={stats.failed} tone={stats.failed ? 'danger' : undefined} />
            <Stat label="Pass rate" value={`${(stats.passRate * 100).toFixed(0)}%`} />
            <Stat label="Duration" value={`${stats.durationMs} ms`} />
          </div>

          <div className="card p-4 grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="eyebrow">Selected run</div>
                <div className="text-sm text-muted mt-1">{run.suite} · {fmtTime(run.startedAt)} · {run.configName} v{run.configVersion}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-sm" onClick={() => { actions.setBaseline(run.suite, run.id); toast.success('Baseline set') }} disabled={baselines[run.suite] === run.id}><Flag size={14} /> {baselines[run.suite] === run.id ? 'Is baseline' : 'Set as baseline'}</button>
                <button className="btn btn-sm" onClick={() => download('arcpilot-run.json', JSON.stringify(run, null, 2))}><Download size={14} /> JSON</button>
                <button className="btn btn-sm" onClick={() => download('arcpilot-junit.xml', toJUnit(run), 'application/xml')}><Download size={14} /> JUnit</button>
                <button className="btn btn-sm" onClick={() => download('arcpilot-report.md', toMarkdown(run, reg ?? undefined), 'text/markdown')}><Download size={14} /> Markdown</button>
              </div>
            </div>

            {trend.length > 1 && (
              <div>
                <div className="eyebrow mb-2">Pass rate over the last {trend.length} runs of this suite</div>
                <div className="flex items-end gap-1.5 h-16" role="img" aria-label={`Pass rates: ${trend.map((t) => `${(suiteStats(t).passRate * 100).toFixed(0)}%`).join(', ')}`}>
                  {trend.map((t) => {
                    const p = suiteStats(t).passRate
                    return <button key={t.id} title={`${fmtTime(t.startedAt)}: ${(p * 100).toFixed(0)}%`} onClick={() => setSelId(t.id)} className="flex-1 min-w-[6px] rounded-sm" style={{ height: `${Math.max(6, p * 100)}%`, background: p === 1 ? 'var(--success)' : 'var(--danger)', opacity: t.id === run.id ? 1 : 0.45 }} />
                  })}
                </div>
              </div>
            )}

            {reg ? (
              <div className="card-inner p-3 text-sm grid gap-1.5">
                <div className="eyebrow">Compared with baseline ({fmtTime(baseline!.startedAt)})</div>
                <div className="flex flex-wrap gap-2">
                  <span className={`badge ${reg.regressions.length ? 'badge-fail' : 'badge-pass'}`}>{reg.regressions.length} regression(s)</span>
                  <span className="badge badge-pass">{reg.fixed.length} fixed</span>
                  <span className="badge">{reg.stillFailing.length} still failing</span>
                  <span className="badge">{reg.newTests.length} new</span>
                  <span className="badge">{reg.removedTests.length} removed</span>
                  <span className="badge">{reg.unchanged} unchanged</span>
                </div>
                {reg.regressions.length > 0 && <div className="text-danger">Regressed: {reg.regressions.map(nameOf).join(', ')}</div>}
                {baseline!.configHash !== run.configHash && <div className="text-subtle">The evaluator configuration changed since the baseline (v{baseline!.configVersion} to v{run.configVersion}).</div>}
              </div>
            ) : (
              <p className="text-sm text-subtle">{baselines[run.suite] ? 'This run is the baseline for its suite.' : 'No baseline set for this suite yet.'}</p>
            )}

            <div className="overflow-x-auto">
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
          </div>

          <div className="card overflow-x-auto">
            <div className="p-4 flex items-center justify-between border-b border-line"><div className="eyebrow">Run history ({runs.length})</div><button className="btn btn-ghost btn-sm" onClick={() => { if (window.confirm('Clear all stored runs and baselines?')) actions.clearRuns() }}>Clear history</button></div>
            <table className="tbl min-w-[640px]">
              <thead><tr><th>Started</th><th>Suite</th><th>Evaluator</th><th>Passed</th><th /></tr></thead>
              <tbody>
                {runs.map((r) => {
                  const s = suiteStats(r)
                  return (
                    <tr key={r.id} data-active={r.id === run.id}>
                      <td className="text-muted">{fmtTime(r.startedAt)}</td>
                      <td>{r.suite}{baselines[r.suite] === r.id && <span className="badge badge-sample ml-2">BASELINE</span>}</td>
                      <td className="text-muted">{r.configName} v{r.configVersion}</td>
                      <td className="mono">{s.passed}/{s.total}</td>
                      <td className="text-right"><button className="btn btn-sm" onClick={() => setSelId(r.id)}>View</button></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
