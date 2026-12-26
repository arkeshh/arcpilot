import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { RULE_DEFAULTS } from '@/engine/templates'
import { RULE_TYPES, type EvaluatorConfig, type Rule, type RuleType } from '@/engine/types'
import { Field } from '@/ui/primitives'
import RuleForm from './RuleForm'

interface Props {
  draft: EvaluatorConfig
  setDraft: (c: EvaluatorConfig) => void
}

export default function RulesTab({ draft, setDraft }: Props) {
  const [addType, setAddType] = useState<RuleType>('required_fields')

  const patchRule = (id: string, patch: Partial<Rule>) => setDraft({ ...draft, rules: draft.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) })
  const move = (i: number, d: -1 | 1) => {
    const rules = [...draft.rules]
    const j = i + d
    if (j < 0 || j >= rules.length) return
    ;[rules[i], rules[j]] = [rules[j], rules[i]]
    setDraft({ ...draft, rules })
  }
  const add = () => {
    let n = draft.rules.length + 1
    while (draft.rules.some((r) => r.id === `r${n}`)) n += 1
    const def = RULE_DEFAULTS[addType]
    setDraft({ ...draft, rules: [...draft.rules, { id: `r${n}`, type: addType, version: 1, label: def.label, config: structuredClone(def.config) }] })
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

      {draft.rules.map((rule, i) => (
        <div key={rule.id} className="card p-4 grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="badge mono">{rule.id}</span>
            <span className="badge">{RULE_DEFAULTS[rule.type].label}</span>
            <span className="badge mono" title="Bumped automatically when this rule changes and the evaluator is saved">v{rule.version}</span>
            <div className="ml-auto flex gap-1">
              <button className="btn btn-ghost btn-sm" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
              <button className="btn btn-ghost btn-sm" aria-label="Move down" disabled={i === draft.rules.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
              <button className="btn btn-ghost btn-sm text-danger" aria-label={`Delete rule ${rule.id}`} disabled={draft.rules.length <= 1} onClick={() => setDraft({ ...draft, rules: draft.rules.filter((r) => r.id !== rule.id) })}><Trash2 size={16} /></button>
            </div>
          </div>
          <Field label="Label" hint={RULE_DEFAULTS[rule.type].help}>
            <input className="input" value={rule.label} maxLength={120} onChange={(e) => patchRule(rule.id, { label: e.target.value })} />
          </Field>
          <RuleForm rule={rule} onChange={(config) => patchRule(rule.id, { config })} />
        </div>
      ))}

      <div className="card p-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1">
          <Field label="Add a rule">
            <select className="input" value={addType} onChange={(e) => setAddType(e.target.value as RuleType)}>
              {RULE_TYPES.map((t) => <option key={t} value={t}>{RULE_DEFAULTS[t].label}</option>)}
            </select>
          </Field>
        </div>
        <button className="btn btn-primary" onClick={add}><Plus size={16} /> Add rule</button>
      </div>
      <p className="text-xs text-subtle">Rules are declarative. ArcPilot never executes JavaScript, Python or shell code from a configuration.</p>
    </div>
  )
}
