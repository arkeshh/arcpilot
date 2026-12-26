import { useMemo, useState } from 'react'
import { Download, Plus, Trash2 } from 'lucide-react'
import { CONFORMANCE_CASES, runConfigConformance, runConformanceCase, type ConformanceCase, type ConformanceResult } from '@/engine/conformance'
import { newId } from '@/engine/hash'
import { ACTIONS, JOB_STATES, ROLES, type Action, type JobState, type MachineOptions, type Role } from '@/engine/types'
import { actions, useStore } from '@/store/store'
import { Field, Stat, StatusBadge, download } from '@/ui/primitives'

type Group = 'all' | ConformanceCase['group']

export default function LocalModelTab({ options }: { options: MachineOptions }) {
  const custom = useStore((s) => s.customConformance)
  const [group, setGroup] = useState<Group>('all')
  const [status, setStatus] = useState<'all' | 'PASS' | 'FAIL'>('all')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const all = useMemo(() => [...CONFORMANCE_CASES, ...custom], [custom])
  const results = useMemo(() => new Map<string, ConformanceResult>(all.map((c) => [c.id, runConformanceCase(c, options)])), [all, options])
  const cfg = useMemo(() => runConfigConformance(), [])
  const shown = all.filter((c) => (group === 'all' || c.group === group) && (status === 'all' || results.get(c.id)?.status === status) && (!q || c.name.toLowerCase().includes(q.toLowerCase())))
  const passed = [...results.values()].filter((r) => r.status === 'PASS').length

  const [draft, setDraft] = useState<ConformanceCase>(blank())
  function blank(): ConformanceCase {
    return { id: newId('cc'), group: 'roles', name: 'Custom case', specRef: 'custom', state: 'Submitted', action: 'complete', roles: ['evaluator'], time: 'before', budget: '5000000', providerSet: true, expect: { ok: true, next: 'Completed' }, custom: true }
  }

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Cases" value={all.length} />
        <Stat label="Passing" value={passed} tone="success" />
        <Stat label="Failing" value={all.length - passed} tone={all.length - passed ? 'danger' : undefined} />
        <Stat label="Config checks" value={`${cfg.filter((c) => c.status === 'PASS').length}/${cfg.length}`} />
      </div>

      <div className="card p-3 flex flex-wrap items-end gap-3">
        <div className="w-40"><Field label="Group"><select className="input" value={group} onChange={(e) => setGroup(e.target.value as Group)}>{['all', 'matrix', 'preconditions', 'roles', 'expiry', 'config'].map((g) => <option key={g}>{g}</option>)}</select></Field></div>
        <div className="w-32"><Field label="Status"><select className="input" value={status} onChange={(e) => setStatus(e.target.value as 'all' | 'PASS' | 'FAIL')}><option>all</option><option>PASS</option><option>FAIL</option></select></Field></div>
        <div className="min-w-[180px] flex-1"><Field label="Search"><input className="input" placeholder="e.g. complete, Funded" value={q} onChange={(e) => setQ(e.target.value)} /></Field></div>
        <button className="btn" onClick={() => setAdding((a) => !a)}><Plus size={16} /> Custom case</button>
        <button className="btn" onClick={() => download('arcpilot-conformance-cases.json', JSON.stringify(all, null, 2))}><Download size={16} /> Cases</button>
        <button className="btn" onClick={() => download('arcpilot-conformance-results.json', JSON.stringify({ model: options, generatedAt: new Date().toISOString(), results: all.map((c) => ({ case: c, result: results.get(c.id) })), config: cfg }, null, 2))}><Download size={16} /> Results</button>
      </div>

      {adding && (
        <div className="card p-4 grid gap-3">
          <div className="eyebrow">New conformance case</div>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Name"><input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            <Field label="Job state"><select className="input" value={draft.state} onChange={(e) => setDraft({ ...draft, state: e.target.value as JobState })}>{JOB_STATES.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Action"><select className="input" value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value as Action })}>{ACTIONS.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Caller role"><select className="input" value={draft.roles[0]} onChange={(e) => setDraft({ ...draft, roles: [e.target.value as Role] })}>{ROLES.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Time"><select className="input" value={draft.time} onChange={(e) => setDraft({ ...draft, time: e.target.value as 'before' | 'after' })}><option value="before">Before expiry</option><option value="after">After expiry</option></select></Field>
            <Field label="Provider set"><select className="input" value={String(draft.providerSet)} onChange={(e) => setDraft({ ...draft, providerSet: e.target.value === 'true' })}><option value="true">Yes</option><option value="false">No</option></select></Field>
            <Field label="Expected"><select className="input" value={draft.expect.ok ? 'ok' : 'revert'} onChange={(e) => setDraft({ ...draft, expect: e.target.value === 'ok' ? { ok: true, next: draft.state } : { ok: false } })}><option value="ok">Succeeds</option><option value="revert">Reverts</option></select></Field>
            {draft.expect.ok && <Field label="State afterwards"><select className="input" value={draft.expect.next ?? draft.state} onChange={(e) => setDraft({ ...draft, expect: { ok: true, next: e.target.value as JobState } })}>{JOB_STATES.map((s) => <option key={s}>{s}</option>)}</select></Field>}
          </div>
          <div><button className="btn btn-primary" onClick={() => { actions.saveConformance({ ...draft, id: newId('cc') }); setAdding(false); setDraft(blank()) }}>Save case</button></div>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="overflow-x-auto max-h-[640px]">
          <table className="tbl min-w-[900px]">
            <thead><tr><th>Attempted action</th><th>Expected</th><th>Actual</th><th>Result</th><th>Explanation</th><th /></tr></thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={6} className="text-muted text-center py-8">No cases match these filters.</td></tr>}
              {shown.map((c) => {
                const r = results.get(c.id)!
                return (
                  <tr key={c.id}>
                    <td><div className="font-medium">{r.attempted}</div><div className="text-[11px] text-subtle">{c.group}{c.custom ? ' · custom' : ''}</div></td>
                    <td className="text-muted">{r.expectedText}</td>
                    <td className="text-muted max-w-[280px]">{r.actualText}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="text-xs text-subtle max-w-[220px]">{c.specRef}</td>
                    <td>{c.custom && <button className="btn btn-ghost btn-sm" aria-label="Delete case" onClick={() => actions.deleteConformance(c.id)}><Trash2 size={14} /></button>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card p-4 grid gap-2">
        <div className="eyebrow">Invalid evaluator configuration</div>
        {cfg.map((c) => (
          <div key={c.caseId} className="flex flex-wrap items-center gap-2 text-sm"><StatusBadge status={c.status} /><span>{c.attempted}</span><span className="text-subtle min-w-0 [overflow-wrap:anywhere]">{c.actualText}</span></div>
        ))}
      </div>
    </div>
  )
}
