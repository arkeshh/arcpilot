import { useMemo, useState } from 'react'
import { Download, Play, Plus, RotateCw } from 'lucide-react'
import { toast } from 'sonner'
import { buildEvidence } from '@/engine/evidence'
import { hashConfig } from '@/engine/evaluator'
import { newId } from '@/engine/hash'
import { toJUnit, toMarkdown } from '@/engine/reports'
import { BUILTIN_SCENARIOS } from '@/engine/scenarios'
import { runSuite, runTestCase } from '@/engine/simulate'
import type { SuiteRun, TestCase, TestResult } from '@/engine/types'
import { actions, useStore } from '@/store/store'
import { Notice, PageHeader, SampleBadge, StatusBadge, download } from '@/ui/primitives'
import ResultDetail from './ResultDetail'
import TestCaseEditor, { blankTest } from './TestCaseEditor'

export default function SimulationLab() {
  const configs = useStore((s) => s.configs)
  const activeId = useStore((s) => s.activeConfigId)
  const custom = useStore((s) => s.customTests)
  const [results, setResults] = useState<Record<string, TestResult>>({})
  const [selected, setSelected] = useState<string>(BUILTIN_SCENARIOS[0].id)
  const [editing, setEditing] = useState<TestCase | null>(null)
  const [busy, setBusy] = useState(false)
  const config = configs.find((c) => c.id === activeId) ?? configs[0]
  const tests = useMemo(() => [...BUILTIN_SCENARIOS, ...custom], [custom])
  const current = tests.find((t) => t.id === selected) ?? tests[0]

  const record = (list: TestResult[]) => setResults((prev) => ({ ...prev, ...Object.fromEntries(list.map((r) => [r.testId, r])) }))

  const runOne = async (t: TestCase) => record([await runTestCase(t, config)])

  const runMany = async (list: TestCase[], suiteName: string) => {
    setBusy(true)
    const run = await runSuite(suiteName, list, config)
    record(run.results)
    if (suiteName === 'Simulation Lab: all tests') actions.addRun(run)
    setBusy(false)
    const failed = run.results.filter((r) => r.status === 'FAIL').length
    toast[failed ? 'warning' : 'success'](`${run.results.length - failed} passed, ${failed} failed`)
  }

  const runFailed = () => runMany(tests.filter((t) => results[t.id]?.status === 'FAIL'), 'Simulation Lab: rerun failed')

  const exportRun = async (fmt: 'json' | 'junit' | 'md') => {
    const done = tests.filter((t) => results[t.id])
    if (done.length === 0) return toast.info('Run at least one test first')
    const run: SuiteRun = { id: newId('run'), suite: 'Simulation Lab', startedAt: new Date().toISOString(), durationMs: Math.round(done.reduce((a, t) => a + results[t.id].durationMs, 0)), configId: config.id, configName: config.name, configVersion: config.version, configHash: await hashConfig(config), results: done.map((t) => results[t.id]) }
    if (fmt === 'json') download('arcpilot-results.json', JSON.stringify(run, null, 2))
    else if (fmt === 'junit') download('arcpilot-junit.xml', toJUnit(run), 'application/xml')
    else download('arcpilot-report.md', toMarkdown(run), 'text/markdown')
  }

  const makeEvidence = async (t: TestCase) => {
    const r = results[t.id]
    if (!r?.evaluation) return
    const bundle = await buildEvidence({ evaluation: r.evaluation, jobId: t.input.job.id, source: 'simulation', timestamp: r.executedAt })
    actions.addEvidence(`${t.name} (${config.name} v${config.version})`, bundle, 'sample')
    toast.success('Evidence bundle saved', { description: 'Open the Evidence view to export or verify it.' })
  }

  const duplicate = (t: TestCase) => {
    const copy: TestCase = { ...structuredClone(t), id: newId('t'), name: `${t.name} (copy)`, builtin: false, tags: ['custom'] }
    actions.saveTest(copy)
    setSelected(copy.id)
    toast.success('Duplicated as a custom test')
  }

  const stats = Object.values(results)
  const passed = stats.filter((r) => r.status === 'PASS').length

  return (
    <div>
      <PageHeader
        title="Simulation Lab"
        subtitle="Run real evaluator and job state-machine logic against test scenarios. Results are computed on every run, never stored as fixtures."
        actions={
          <>
            <select className="input !w-auto" aria-label="Evaluator under test" value={config.id} onChange={(e) => actions.setActiveConfig(e.target.value)}>
              {configs.map((c) => <option key={c.id} value={c.id}>{c.name} (v{c.version})</option>)}
            </select>
            <button className="btn" onClick={() => setEditing(blankTest())}><Plus size={16} /> New test</button>
            <button className="btn" disabled={busy || !stats.some((r) => r.status === 'FAIL')} onClick={() => void runFailed()}><RotateCw size={16} /> Rerun failed</button>
            <button className="btn btn-primary" disabled={busy} onClick={() => void runMany(tests, 'Simulation Lab: all tests')}><Play size={16} /> Run all</button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-muted">
        <SampleBadge />
        <span>Built-in scenarios use a synthetic job, synthetic addresses and a fixed clock. They expect the API Research Report rule IDs.</span>
      </div>

      {editing ? (
        <TestCaseEditor initial={editing} onCancel={() => setEditing(null)} onSave={(t) => { actions.saveTest(t); setSelected(t.id); setEditing(null); toast.success('Test case saved') }} />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div className="card overflow-hidden self-start">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 border-b border-line">
              <div className="text-sm text-muted">{stats.length ? `${passed} of ${stats.length} run tests passing` : `${tests.length} tests, none run yet`}</div>
              <div className="flex gap-1">
                <button className="btn btn-ghost btn-sm" onClick={() => void exportRun('json')}><Download size={14} /> JSON</button>
                <button className="btn btn-ghost btn-sm" onClick={() => void exportRun('junit')}><Download size={14} /> JUnit</button>
                <button className="btn btn-ghost btn-sm" onClick={() => void exportRun('md')}><Download size={14} /> Markdown</button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th>Test</th><th>Expected</th><th>Actual</th><th>Result</th></tr></thead>
                <tbody>
                  {tests.map((t) => {
                    const r = results[t.id]
                    return (
                      <tr key={t.id} data-active={t.id === current.id} className="cursor-pointer" onClick={() => setSelected(t.id)}>
                        <td>
                          <button className="text-left font-medium hover:underline" onClick={() => setSelected(t.id)}>{t.name}</button>
                          {!t.builtin && <span className="badge ml-2">CUSTOM</span>}
                        </td>
                        <td className="text-muted">{t.expected.outcome}</td>
                        <td className="text-muted">{r ? r.actual.outcome : '—'}</td>
                        <td>{r ? <StatusBadge status={r.status} /> : <span className="badge">NOT RUN</span>}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <ResultDetail
            test={current}
            result={results[current.id]}
            onRun={() => void runOne(current)}
            onEdit={() => setEditing(current)}
            onDuplicate={() => duplicate(current)}
            onDelete={current.builtin ? undefined : () => { actions.deleteTest(current.id); setSelected(BUILTIN_SCENARIOS[0].id) }}
            onEvidence={() => void makeEvidence(current)}
          />
        </div>
      )}
      <div className="mt-4">
        <Notice title="What a PASS means">
          A pass means the evaluator and the local state-machine model behaved as the test expected. Deterministic validation cannot establish that a deliverable is factually accurate or of good quality, and the local model is not a deployed contract.
        </Notice>
      </div>
    </div>
  )
}
