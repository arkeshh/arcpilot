import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { RULE_DEFAULTS } from '@/engine/templates'
import { RULE_TYPES, type EvaluatorConfig, type Rule, type RuleType } from '@/engine/types'
import { Field } from '@/ui/primitives'
import { RULE_GROUPS, groupOf } from './groups'
import RuleForm from './RuleForm'

interface Props {
  draft: EvaluatorConfig
  setDraft: (c: EvaluatorConfig) => void
  /** Validation problems keyed by rule index, from the live validation of the draft. */
  issues: Record<number, string[]>
}

export default function RulesTab({ draft, setDraft, issues }: Props) {
  const [addType, setAddType] = useState<RuleType>('required_fields')
  const [closedGroups, setClosedGroups] = useState<Set<string>>(new Set())
  const [closedRules, setClosedRules] = useState<Set<string>>(() => new Set(draft.rules.length > 6 ? draft.rules.map((r) => r.id) : []))

  const toggle = (set: Set<string>, id: string, write: (s: Set<string>) => void) => {
    const next = new Set(set)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    write(next)
  }

  const patchRule = (id: string, patch: Partial<Rule>) => setDraft({ ...draft, rules: draft.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) })
  /** Moves a rule past its neighbour inside the same group, so the order within a group is what the user sees. */
  const move = (rule: Rule, d: -1 | 1) => {
    const gid = groupOf(rule.type).id
    const idxs = draft.rules.map((r, i) => (groupOf(r.type).id === gid ? i : -1)).filter((i) => i >= 0)
    const pos = idxs.indexOf(draft.rules.indexOf(rule))
    const other = idxs[pos + d]
    if (other === undefined) return
    const rules = [...draft.rules]
    const a = draft.rules.indexOf(rule)
    ;[rules[a], rules[other]] = [rules[other], rules[a]]
    setDraft({ ...draft, rules })
  }
  const add = () => {
    let n = draft.rules.length + 1
    while (draft.rules.some((r) => r.id === `r${n}`)) n += 1
    const def = RULE_DEFAULTS[addType]
    setDraft({ ...draft, rules: [...draft.rules, { id: `r${n}`, type: addType, version: 1, label: def.label, config: structuredClone(def.config) }] })
    setClosedGroups((s) => { const x = new Set(s); x.delete(groupOf(addType).id); return x })
  }

  return (
    <div className="grid gap-4">
      <div className="card p-4 grid gap-3 sm:grid-cols-2">
        <Field label="Evaluator name">
          <input className="input" value={draft.name} maxLength={120} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </Field>
        <Field label="Description">
          <input className="input" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        </Field>
      </div>

      {RULE_GROUPS.map((group) => {
        const rules = draft.rules.filter((r) => groupOf(r.type).id === group.id)
        if (rules.length === 0) return null
        const closed = closedGroups.has(group.id)
        return (
          <section key={group.id} className="card overflow-hidden" aria-label={group.label}>
            <button type="button" className="w-full flex items-center gap-2.5 px-4 py-3 text-left hover:bg-surface-strong" aria-expanded={!closed} onClick={() => toggle(closedGroups, group.id, setClosedGroups)}>
              {closed ? <ChevronRight size={16} className="text-subtle" /> : <ChevronDown size={16} className="text-subtle" />}
              <span className="font-semibold text-[14px]">{group.label}</span>
              <span className="badge">{rules.length}</span>
              <span className="text-xs text-subtle hidden sm:inline">{group.help}</span>
            </button>
            {!closed && (
              <div className="grid gap-3 p-3 pt-0">
                {rules.map((rule, k) => {
                  const idx = draft.rules.indexOf(rule)
                  const probs = issues[idx] ?? []
                  const open = !closedRules.has(rule.id)
                  return (
                    <div key={rule.id} className={`card-inner ${probs.length ? '!border-[var(--danger)]' : ''}`}>
                      <div className="flex items-center gap-2 px-3 py-2.5">
                        <button type="button" className="btn btn-ghost btn-icon !min-h-[30px] !min-w-[30px] shrink-0" aria-label={open ? `Collapse ${rule.label}` : `Expand ${rule.label}`} aria-expanded={open} onClick={() => toggle(closedRules, rule.id, setClosedRules)}>
                          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-[13.5px] truncate">{rule.label}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className="badge">{RULE_DEFAULTS[rule.type].label}</span>
                            <span className="badge mono">{rule.id}</span>
                            <span className="badge mono" title="Bumped automatically when this rule changes and the evaluator is saved">v{rule.version}</span>
                            {probs.length > 0 && <span className="badge badge-fail">{probs.length} issue{probs.length > 1 ? 's' : ''}</span>}
                          </div>
                        </div>
                        <div className="flex gap-0.5 shrink-0">
                          <button className="btn btn-ghost btn-sm" aria-label="Move up" disabled={k === 0} onClick={() => move(rule, -1)}><ArrowUp size={15} /></button>
                          <button className="btn btn-ghost btn-sm" aria-label="Move down" disabled={k === rules.length - 1} onClick={() => move(rule, 1)}><ArrowDown size={15} /></button>
                          <button className="btn btn-ghost btn-sm text-danger" aria-label={`Delete rule ${rule.id}`} disabled={draft.rules.length <= 1} onClick={() => setDraft({ ...draft, rules: draft.rules.filter((r) => r.id !== rule.id) })}><Trash2 size={15} /></button>
                        </div>
                      </div>
                      {open && (
                        <div className="grid gap-3 px-3 pb-3 border-t border-line pt-3">
                          <Field label="Label" hint={RULE_DEFAULTS[rule.type].help}>
                            <input className="input" value={rule.label} maxLength={120} onChange={(e) => patchRule(rule.id, { label: e.target.value })} />
                          </Field>
                          <RuleForm rule={rule} onChange={(config) => patchRule(rule.id, { config })} />
                          {probs.length > 0 && <ul className="text-xs text-danger list-disc pl-5" role="alert">{probs.map((p) => <li key={p}>{p}</li>)}</ul>}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )
      })}

      <div className="card p-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1">
          <Field label="Add a rule">
            <select className="input" value={addType} onChange={(e) => setAddType(e.target.value as RuleType)}>
              {RULE_GROUPS.map((g) => (
                <optgroup key={g.id} label={g.label}>{g.types.filter((t) => RULE_TYPES.includes(t)).map((t) => <option key={t} value={t}>{RULE_DEFAULTS[t].label}</option>)}</optgroup>
              ))}
            </select>
          </Field>
        </div>
        <button className="btn btn-primary" onClick={add}><Plus size={16} /> Add rule</button>
      </div>
      <p className="text-xs text-subtle">Rules are declarative. ArcPilot never executes JavaScript, Python or shell code from a configuration. Groups only organise this view and are not saved in the configuration.</p>
    </div>
  )
}
