import { useMemo, useState } from 'react'
import { ADVERSARIAL_SCENARIOS } from '@/engine/adversarial'
import { diffConfigs } from '@/engine/reports'
import { BUILTIN_SCENARIOS } from '@/engine/scenarios'
import { runSuite } from '@/engine/simulate'
import type { EvaluatorConfig, TestResult } from '@/engine/types'
import { useStore } from '@/store/store'
import { Field, Notice, Panel, Stat } from '@/ui/primitives'

interface Option { key: string; label: string; config: EvaluatorConfig }
interface Row { id: string; name: string; a: TestResult; b: TestResult; differs: boolean }

const outcome = (r: TestResult) => `${r.actual.outcome}${r.actual.failedRules.length ? ` (${r.actual.failedRules.join(', ')})` : ''}${r.actual.errorCode ? ` [${r.actual.errorCode}]` : ''}`

/** Evaluator playground: run every scenario against two configurations and show where they disagree. */
export default function CompareTab({ draft, saved }: { draft: EvaluatorConfig; saved: EvaluatorConfig }) {
  const configs = useStore((s) => s.configs)
  const versions = useStore((s) => s.versions)
  const custom = useStore((s) => s.customTests)
  const options = useMemo<Option[]>(() => {
    const o: Option[] = [{ key: 'draft', label: `${draft.name}: current draft (unsaved edits included)`, config: draft }]
    for (const c of configs) o.push({ key: `cur:${c.id}`, label: `${c.name} v${c.version} (saved)`, config: c })
    for (const [id, list] of Object.entries(versions)) for (const v of list) if (!configs.some((c) => c.id === id && c.version === v.version)) o.push({ key: `ver:${id}:${v.version}`, label: `${v.config.name} v${v.version} (older version)`, config: v.config })
    return o
  }, [configs, versions, draft])
  const [a, setA] = useState('draft')
  const [b, setB] = useState(() => `cur:${saved.id}`)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [onlyDiff, setOnlyDiff] = useState(true)
  const A = options.find((x) => x.key === a)
  const B = options.find((x) => x.key === b)

  const run = async () => {
    if (!A || !B) return
    setBusy(true)
    const tests = [...BUILTIN_SCENARIOS, ...ADVERSARIAL_SCENARIOS, ...custom]
    const [ra, rb] = await Promise.all([runSuite('A', tests, A.config), runSuite('B', tests, B.config)])
    setRows(tests.map((t, i) => ({ id: t.id, name: t.name, a: ra.results[i], b: rb.results[i], differs: outcome(ra.results[i]) !== outcome(rb.results[i]) })))
    setBusy(false)
  }
  const diffs = A && B ? diffConfigs(A.config, B.config) : []
  const shown = rows?.filter((r) => !onlyDiff || r.differs) ?? []

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Evaluator A"><select className="input" value={a} onChange={(e) => { setA(e.target.value); setRows(null) }}>{options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></Field>
        <Field label="Evaluator B"><select className="input" value={b} onChange={(e) => { setB(e.target.value); setRows(null) }}>{options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={busy || !A || !B} onClick={() => void run()}>{busy ? 'Running…' : 'Run every scenario on both'}</button>
        {rows && <label className="text-sm flex items-center gap-2"><input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} />Only scenarios where they differ</label>}
      </div>
      <Panel title="Rule changes between A and B">
        {diffs.length === 0 ? <p className="text-sm text-muted">The two evaluators have the same rules.</p> : <ul className="grid gap-1.5 text-[13px]">{diffs.map((d) => <li key={d.ruleId}><span className={`badge mr-2 ${d.kind === 'added' ? 'badge-pass' : d.kind === 'removed' ? 'badge-fail' : 'badge-warn'}`}>{d.kind}</span><span className="mono text-xs text-subtle mr-2">{d.ruleId}</span>{d.label}</li>)}</ul>}
      </Panel>
      {rows && (
        <>
          <div className="grid gap-3 sm:grid-cols-3"><Stat label="Scenarios" value={rows.length} /><Stat label="Same outcome" value={rows.filter((r) => !r.differs).length} tone="success" /><Stat label="Different outcome" value={rows.filter((r) => r.differs).length} tone={rows.some((r) => r.differs) ? 'danger' : undefined} /></div>
          <Panel title="Outcome per scenario">
            {shown.length === 0 ? <p className="text-sm text-muted">{rows.some((r) => r.differs) ? 'Nothing to show.' : 'Every scenario has the same outcome under both evaluators.'}</p> : (
              <div className="overflow-x-auto -mx-4 -my-4">
                <table className="tbl min-w-[720px]"><thead><tr><th>Scenario</th><th>A</th><th>B</th></tr></thead>
                  <tbody>{shown.map((r) => <tr key={r.id}><td>{r.name}{r.differs && <span className="badge badge-warn ml-2">differs</span>}</td><td className="text-[13px]">{outcome(r.a)}</td><td className="text-[13px]">{outcome(r.b)}</td></tr>)}</tbody></table>
              </div>
            )}
          </Panel>
        </>
      )}
      <Notice>Outcomes are computed live with the real evaluator and the local job model. A difference means the two rule sets disagree on that scenario; it does not say which one is right.</Notice>
    </div>
  )
}
