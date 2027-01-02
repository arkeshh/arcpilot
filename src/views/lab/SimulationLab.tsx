import { useMemo, useState } from 'react'
import { CheckCircle2, Copy, Download, FlaskConical, Play, Plus, RotateCw, Search, ShieldAlert, Trash2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { buildEvidence } from '@/engine/evidence'
import { hashConfig } from '@/engine/evaluator'
import { newId } from '@/engine/hash'
import { toJUnit, toMarkdown } from '@/engine/reports'
import { BUILTIN_SCENARIOS } from '@/engine/scenarios'
import { ADVERSARIAL_SCENARIOS } from '@/engine/adversarial'
import { runSuite, runTestCase } from '@/engine/simulate'
import type { SuiteRun, TestCase, TestResult } from '@/engine/types'
import { usePending } from '@/nav'
import { actions, useStore } from '@/store/store'
import { useConfirm } from '@/ui/confirm'
import { Dot, Notice, PageHeader, Panel, SampleBadge, download, fmtRel } from '@/ui/primitives'
import FailureDebugger from './FailureDebugger'
import ResultDetail from './ResultDetail'
import TestCaseEditor, { blankTest } from './TestCaseEditor'

type Filter = 'all' | 'standard' | 'adversarial' | 'custom' | 'failed' | 'notrun'
interface LogLine { at: string; level: 'INFO' | 'PASS' | 'FAIL'; text: string }

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'standard', label: 'Standard' },
  { id: 'adversarial', label: 'Adversarial' },
  { id: 'custom', label: 'Custom' },
  { id: 'all', label: 'All' },
  { id: 'failed', label: 'Failed' },
  { id: 'notrun', label: 'Not run' },
]

const clock = () => new Date().toLocaleTimeString([], { hour12: false })

export default function SimulationLab() {
  const confirm = useConfirm()
  const configs = useStore((s) => s.configs)
  const activeId = useStore((s) => s.activeConfigId)
  const custom = useStore((s) => s.customTests)
  const [results, setResults] = useState<Record<string, TestResult>>({})
  const [selected, setSelected] = useState<string>(BUILTIN_SCENARIOS[0].id)
  const [editing, setEditing] = useState<TestCase | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [logs, setLogs] = useState<LogLine[]>([])
  const [lastRunAt, setLastRunAt] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('standard')
  const config = configs.find((c) => c.id === activeId) ?? configs[0]
  const tests = useMemo(() => [...BUILTIN_SCENARIOS, ...ADVERSARIAL_SCENARIOS, ...custom], [custom])
  const isAdversarial = (t: TestCase) => !!t.tags?.includes('adversarial')
  const standard = useMemo(() => tests.filter((t) => !t.tags?.includes('adversarial')), [tests])
  const adversarial = useMemo(() => tests.filter((t) => t.tags?.includes('adversarial')), [tests])
  const current = tests.find((t) => t.id === selected) ?? tests[0]
  const busy = progress !== null
  usePending('lab', setSelected)

  const log = (level: LogLine['level'], text: string) => setLogs((l) => [...l, { at: clock(), level, text }])
  const record = (list: TestResult[]) => setResults((prev) => ({ ...prev, ...Object.fromEntries(list.map((r) => [r.testId, r])) }))

  const logResult = (r: TestResult) => log(r.status === 'PASS' ? 'PASS' : 'FAIL', r.status === 'PASS' ? `${r.testName} (${r.durationMs} ms)` : `${r.testName}: ${r.failureReason ?? 'result differs from the expectation'}`)

  const runOne = async (t: TestCase) => {
    log('INFO', `Running "${t.name}" against ${config.name} v${config.version}`)
    const r = await runTestCase(t, config)
    record([r])
    logResult(r)
    setLastRunAt(new Date().toISOString())
  }

  const runMany = async (list: TestCase[], suiteName: string, saveRun: boolean) => {
    if (list.length === 0) return
    setProgress({ done: 0, total: list.length })
    log('INFO', `${suiteName}: ${list.length} scenario${list.length > 1 ? 's' : ''} against ${config.name} v${config.version}`)
    const run = await runSuite(suiteName, list, config, undefined, (r, done, total) => {
      logResult(r)
      record([r])
      setProgress({ done, total })
    })
    if (saveRun) actions.addRun(run)
    setProgress(null)
    setLastRunAt(run.startedAt)
    const failed = run.results.filter((r) => r.status === 'FAIL').length
    log('INFO', `Finished: ${run.results.length - failed} passed, ${failed} failed in ${run.durationMs} ms${saveRun ? '. Saved to Regression History.' : '.'}`)
    toast[failed ? 'warning' : 'success'](`${run.results.length - failed} passed, ${failed} failed`)
  }

  const runFailed = () => runMany(tests.filter((t) => results[t.id]?.status === 'FAIL'), 'Simulation Lab: rerun failed', false)

  const exportRun = async (fmt: 'json' | 'junit' | 'md') => {
    const done = tests.filter((t) => results[t.id])
    if (done.length === 0) return toast.info('Run at least one scenario first')
    const run: SuiteRun = { id: newId('run'), suite: 'Scenario Lab', startedAt: new Date().toISOString(), durationMs: Math.round(done.reduce((a, t) => a + results[t.id].durationMs, 0)), configId: config.id, configName: config.name, configVersion: config.version, configHash: await hashConfig(config), results: done.map((t) => results[t.id]) }
    if (fmt === 'json') download('arcpilot-results.json', JSON.stringify(run, null, 2))
    else if (fmt === 'junit') download('arcpilot-junit.xml', toJUnit(run), 'application/xml')
    else download('arcpilot-report.md', toMarkdown(run), 'text/markdown')
  }

  const makeEvidence = async (t: TestCase) => {
    const r = results[t.id]
    if (!r?.evaluation) return
    const bundle = await buildEvidence({ evaluation: r.evaluation, jobId: t.input.job.id, source: 'simulation', timestamp: r.executedAt })
    actions.addEvidence(`${t.name} (${config.name} v${config.version})`, bundle, 'sample')
    log('INFO', `Evidence bundle saved for "${t.name}"`)
    toast.success('Evidence bundle saved', { description: 'Open the Evidence Vault to export or verify it.' })
  }

  const duplicate = (t: TestCase) => {
    const copy: TestCase = { ...structuredClone(t), id: newId('t'), name: `${t.name} (copy)`, builtin: false, tags: ['custom'] }
    actions.saveTest(copy)
    setSelected(copy.id)
    toast.success('Duplicated as a custom scenario')
  }

  const remove = async (t: TestCase) => {
    if (await confirm({ title: `Delete "${t.name}"?`, body: 'The custom scenario is removed from this browser. Built-in scenarios cannot be deleted.', confirmLabel: 'Delete scenario', destructive: true })) {
      actions.deleteTest(t.id)
      setSelected(BUILTIN_SCENARIOS[0].id)
      toast.success('Scenario deleted')
    }
  }

  const visible = tests.filter((t) => {
    if (query.trim() && !`${t.name} ${t.description}`.toLowerCase().includes(query.trim().toLowerCase())) return false
    if (filter === 'standard') return !isAdversarial(t)
    if (filter === 'adversarial') return isAdversarial(t)
    if (filter === 'custom') return !t.builtin
    if (filter === 'failed') return results[t.id]?.status === 'FAIL'
    if (filter === 'notrun') return !results[t.id]
    return true
  })

  const ran = tests.filter((t) => results[t.id])
  const passed = ran.filter((t) => results[t.id].status === 'PASS').length
  const failed = ran.length - passed
  const totalMs = Math.round(ran.reduce((a, t) => a + results[t.id].durationMs, 0))

  return (
    <div>
      <PageHeader
        title="Scenario Lab"
        subtitle="Run real evaluator and job state-machine logic against scenarios. Results are computed on every run, never stored as fixtures."
        actions={
          <>
            <select className="input !w-auto max-w-[260px]" aria-label="Evaluator under test" value={config.id} onChange={(e) => actions.setActiveConfig(e.target.value)}>
              {configs.map((c) => <option key={c.id} value={c.id}>{c.name} (v{c.version})</option>)}
            </select>
            <button className="btn" onClick={() => setEditing(blankTest())}><Plus size={15} /> New scenario</button>
            <button className="btn" disabled={busy || failed === 0} onClick={() => void runFailed()}><RotateCw size={15} /> Rerun failed</button>
            <button className="btn btn-primary" disabled={busy} onClick={() => void runMany(standard, 'Simulation Lab: all tests', true)}><Play size={15} /> Run suite</button>
            <button className="btn" disabled={busy} onClick={() => void runMany(adversarial, 'Simulation Lab: adversarial', true)} title="Runs the adversarial scenarios as their own suite, so it does not change the standard suite's baseline"><ShieldAlert size={15} /> Run adversarial</button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3 text-[13px] text-muted">
        <SampleBadge />
        <span>Built-in scenarios use a synthetic job, synthetic addresses and a fixed clock. They expect the API Research Report rule IDs.</span>
      </div>

      {editing ? (
        <TestCaseEditor initial={editing} onCancel={() => setEditing(null)} onSave={(t) => { actions.saveTest(t); setSelected(t.id); setEditing(null); toast.success('Scenario saved') }} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[290px_minmax(0,1fr)]">
          <Panel title="Scenario library" aside={<span className="tabular-nums">{visible.length} of {tests.length}</span>} className="self-start">
            <div className="grid gap-3 -m-1">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
                <input className="input !pl-8" placeholder="Search scenarios" aria-label="Search scenarios" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter scenarios">
                {FILTERS.map((f) => (
                  <button key={f.id} type="button" aria-pressed={filter === f.id} className={`chip cursor-pointer !h-7 ${filter === f.id ? '!border-[var(--accent)] !text-ink' : ''}`} onClick={() => setFilter(f.id)}>{f.label}</button>
                ))}
              </div>
              <ul className="grid gap-1 max-h-[560px] overflow-auto">
                {visible.map((t) => {
                  const r = results[t.id]
                  return (
                    <li key={t.id}>
                      <button type="button" aria-current={t.id === current.id} onClick={() => setSelected(t.id)} className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors ${t.id === current.id ? 'border-[var(--accent)] bg-surface-strong' : 'border-transparent hover:bg-surface-strong'}`}>
                        <div className="flex items-center gap-2">
                          <Dot tone={!r ? 'idle' : r.status === 'PASS' ? 'success' : 'danger'} />
                          <span className="text-[13.5px] font-medium truncate">{t.name}</span>
                          <span className={`badge ml-auto ${t.builtin ? '' : 'badge-info'}`}>{isAdversarial(t) ? (t.tags?.includes('blind-spot') ? 'Blind spot' : 'Guard') : t.builtin ? 'Built-in' : 'Custom'}</span>
                        </div>
                        <div className="text-xs text-subtle mt-1 truncate pl-4">{r ? `${r.status === 'PASS' ? 'Passed' : 'Failed'} · expected ${t.expected.outcome}` : `Not run · expected ${t.expected.outcome}`}</div>
                      </button>
                    </li>
                  )
                })}
                {visible.length === 0 && <li className="text-sm text-muted px-1 py-4 text-center">No scenario matches these filters.</li>}
              </ul>
            </div>
          </Panel>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px] content-start">
            <div className="min-w-0 grid gap-4 content-start">
              {busy && progress && (
                <div className="card p-4 grid gap-2" role="status" aria-live="polite">
                  <div className="flex items-center justify-between text-sm"><span className="font-medium">Running scenarios</span><span className="mono text-muted">{progress.done} / {progress.total}</span></div>
                  <div className="progress"><span style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="card p-3.5"><div className="eyebrow">Passed</div><div className={`display text-xl font-semibold mt-1 tabular-nums ${ran.length && failed === 0 ? 'text-success' : failed ? 'text-danger' : ''}`}>{ran.length ? `${passed}/${ran.length}` : '—'}</div></div>
                <div className="card p-3.5"><div className="eyebrow">Duration</div><div className="display text-xl font-semibold mt-1 tabular-nums">{ran.length ? `${totalMs} ms` : '—'}</div></div>
                <div className="card p-3.5"><div className="eyebrow">Last run</div><div className="display text-xl font-semibold mt-1">{lastRunAt ? fmtRel(lastRunAt) : 'Not yet'}</div></div>
              </div>

              {ran.length > 0 && !busy && (
                <div className={`card p-3.5 flex flex-wrap items-center gap-3 text-sm ${failed ? '!border-[var(--danger)]' : '!border-[var(--success)]'}`} role="status">
                  {failed === 0 ? <CheckCircle2 size={18} className="text-success" /> : <XCircle size={18} className="text-danger" />}
                  <span className="font-medium">{failed === 0 ? `All ${ran.length} executed scenarios behaved as expected.` : `${failed} of ${ran.length} executed scenarios differ from their expectation.`}</span>
                  <span className="ml-auto flex gap-1">
                    <button className="btn btn-ghost btn-sm" onClick={() => void exportRun('json')}><Download size={14} /> JSON</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => void exportRun('junit')}><Download size={14} /> JUnit</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => void exportRun('md')}><Download size={14} /> Markdown</button>
                  </span>
                </div>
              )}
              {ran.length === 0 && (
                <div className="card p-3.5 flex items-center gap-3 text-sm text-muted"><FlaskConical size={17} className="text-subtle" />No scenario has run yet. Choose "Run suite" or run one scenario below.
                  <span className="ml-auto flex gap-1">
                    <button className="btn btn-ghost btn-sm" onClick={() => void exportRun('json')}><Download size={14} /> JSON</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => void exportRun('junit')}><Download size={14} /> JUnit</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => void exportRun('md')}><Download size={14} /> Markdown</button>
                  </span>
                </div>
              )}

              <ResultDetail
                test={current}
                result={results[current.id]}
                onRun={() => void runOne(current)}
                onEdit={() => setEditing(current)}
                onDuplicate={() => duplicate(current)}
                onDelete={current.builtin ? undefined : () => void remove(current)}
                onEvidence={() => void makeEvidence(current)}
              />
              {results[current.id] && <FailureDebugger test={current} result={results[current.id]} config={config} />}
            </div>

            <Panel
              title="Execution logs"
              className="self-start"
              aside={
                <>
                  <button className="btn btn-ghost btn-sm" aria-label="Copy logs" disabled={logs.length === 0} onClick={() => void navigator.clipboard.writeText(logs.map((l) => `${l.at} [${l.level}] ${l.text}`).join('\n')).then(() => toast.success('Logs copied'), () => toast.error('Clipboard unavailable'))}><Copy size={13} /></button>
                  <button className="btn btn-ghost btn-sm" aria-label="Clear logs" disabled={logs.length === 0} onClick={() => setLogs([])}><Trash2 size={13} /></button>
                </>
              }
            >
              {logs.length === 0 ? (
                <p className="text-sm text-muted">Logs are written as scenarios run: what ran, against which evaluator version, and why anything failed.</p>
              ) : (
                <ol className="mono text-[11.5px] leading-relaxed grid gap-1 max-h-[480px] overflow-auto" aria-label="Execution log">
                  {logs.map((l, i) => (
                    <li key={i} className="break-words"><span className="text-subtle">{l.at}</span> <span className={l.level === 'PASS' ? 'text-success' : l.level === 'FAIL' ? 'text-danger' : 'text-accent'}>[{l.level}]</span> {l.text}</li>
                  ))}
                </ol>
              )}
            </Panel>
          </div>
        </div>
      )}
      <div className="mt-5">
        <Notice title="What a PASS means">
          A pass means the evaluator and the local state-machine model behaved as the scenario expected. Deterministic validation cannot establish that a deliverable is factually accurate or of good quality, and the local model is not a deployed contract.
        </Notice>
      </div>
    </div>
  )
}
