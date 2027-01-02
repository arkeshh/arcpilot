import { useEffect, useState } from 'react'
import { ADVERSARIAL_SCENARIOS } from '@/engine/adversarial'
import { BUILTIN_SCENARIOS } from '@/engine/scenarios'
import { runSuite } from '@/engine/simulate'
import { RULE_DEFAULTS } from '@/engine/templates'
import { RULE_TYPES, type EvaluatorConfig, type RuleType } from '@/engine/types'
import { useStore } from '@/store/store'
import { Notice, Panel, Stat } from '@/ui/primitives'

interface TypeCoverage { type: RuleType; rules: number; passed: number; failed: number }
interface RuleCoverage { id: string; label: string; type: RuleType; passed: number; failed: number }

/**
 * Which rule types the evaluator uses, and which of them the scenarios actually exercise in both directions.
 * Computed by running every scenario (standard, adversarial and yours) against the draft, so it follows the editor.
 */
export default function CoverageTab({ draft }: { draft: EvaluatorConfig }) {
  const custom = useStore((s) => s.customTests)
  const [data, setData] = useState<{ types: TypeCoverage[]; rules: RuleCoverage[]; scenarios: number; evaluated: number } | null>(null)

  useEffect(() => {
    let live = true
    const tests = [...BUILTIN_SCENARIOS, ...ADVERSARIAL_SCENARIOS, ...custom]
    void runSuite('coverage', tests, draft).then((run) => {
      if (!live) return
      const byRule = new Map<string, RuleCoverage>(draft.rules.map((r) => [r.id, { id: r.id, label: r.label, type: r.type, passed: 0, failed: 0 }]))
      let evaluated = 0
      for (const res of run.results) {
        if (!res.evaluation) continue
        evaluated++
        for (const c of res.evaluation.checks) {
          const row = byRule.get(c.ruleId)
          if (!row) continue
          if (c.result === 'pass') row.passed++
          else row.failed++
        }
      }
      const rules = [...byRule.values()]
      const types = RULE_TYPES.map((type) => {
        const mine = rules.filter((r) => r.type === type)
        return { type, rules: mine.length, passed: mine.reduce((n, r) => n + r.passed, 0), failed: mine.reduce((n, r) => n + r.failed, 0) }
      })
      setData({ types, rules, scenarios: tests.length, evaluated })
    })
    return () => { live = false }
  }, [draft, custom])

  if (!data) return <p className="text-sm text-muted">Running every scenario against the draft…</p>
  const used = data.types.filter((t) => t.rules > 0)
  const both = used.filter((t) => t.passed > 0 && t.failed > 0)
  const status = (t: TypeCoverage) => (t.rules === 0 ? { label: 'Not used', tone: '' } : t.passed > 0 && t.failed > 0 ? { label: 'Tested both ways', tone: 'badge-pass' } : t.failed === 0 ? { label: 'Never fails in any scenario', tone: 'badge-warn' } : { label: 'Never passes in any scenario', tone: 'badge-warn' })
  const untested = data.rules.filter((r) => r.failed === 0 || r.passed === 0)

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Rule types used" value={`${used.length} of ${RULE_TYPES.length}`} />
        <Stat label="Tested both ways" value={`${both.length} of ${used.length}`} tone={both.length === used.length && used.length > 0 ? 'success' : undefined} />
        <Stat label="Scenarios run" value={data.scenarios} />
        <Stat label="Reached the rules" value={data.evaluated} />
      </div>
      <Panel title="Rule types">
        <div className="overflow-x-auto -mx-4 -my-4">
          <table className="tbl min-w-[620px]">
            <thead><tr><th>Rule type</th><th>In this evaluator</th><th>Passes seen</th><th>Failures seen</th><th>Coverage</th></tr></thead>
            <tbody>{data.types.map((t) => { const s = status(t); return (
              <tr key={t.type}><td><div className="font-medium">{RULE_DEFAULTS[t.type].label}</div><div className="mono text-xs text-subtle">{t.type}</div></td><td className="tabular-nums">{t.rules}</td><td className="tabular-nums">{t.rules ? t.passed : '-'}</td><td className="tabular-nums">{t.rules ? t.failed : '-'}</td><td><span className={`badge ${s.tone}`}>{s.label}</span></td></tr>
            ) })}</tbody>
          </table>
        </div>
      </Panel>
      {untested.length > 0 && (
        <Notice tone="warn" title={`${untested.length} rule${untested.length === 1 ? '' : 's'} with one side untested`}>
          A rule that never fails in any scenario has no test that would catch it being too lenient, and one that never passes may be unreachable. Add a custom scenario in the Scenario Lab for: {untested.map((r) => r.label).join('; ')}.
        </Notice>
      )}
      <p className="text-xs text-subtle">The built-in and adversarial scenarios are written for the API Research Report rule IDs, so an evaluator with other rule IDs will show little coverage until you add scenarios of your own. Coverage counts observed outcomes; it does not say the scenarios are good.</p>
    </div>
  )
}
