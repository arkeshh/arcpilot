import { Bug } from 'lucide-react'
import { describeRule } from '@/engine/describe'
import { RULE_DEFAULTS } from '@/engine/templates'
import type { ErrorCode, EvaluatorConfig, TestCase, TestResult } from '@/engine/types'
import { Panel } from '@/ui/primitives'

const REVERT_HINT: Record<ErrorCode, string> = {
  unauthorized: 'The caller is not the address allowed to do this. For evaluate, that must be the job\'s evaluator; change "Caller" in the scenario, or fix the job\'s roles.',
  invalid_state: 'The job was not in a state that allows this action (for example, evaluating a job that is not Submitted, or settling one that is already settled).',
  expired: 'The action came at or after the job\'s expiry. Move the evaluation time earlier, or expect the refund path instead.',
  not_expired: 'A refund was claimed before the job expired. Move the time to or past the expiry.',
  zero_budget: 'The job has no budget, which the draft does not allow when funding.',
  budget_mismatch: 'The expected budget does not equal the job\'s budget.',
  provider_not_set: 'No provider has been set on the job yet.',
  invalid_config: 'The evaluator configuration is invalid, so no rule ran. Fix it in the Evaluator Studio (the Visual builder shows each issue).',
  zero_address: 'An address argument was the zero address.',
  invalid_time: 'A time value is not usable.',
} as unknown as Record<ErrorCode, string>

/**
 * Explains a failed scenario without guessing: which rules contradicted the expectation, what the rule demands in plain English,
 * what it saw, and what to change. Every line is derived from this run's result and the evaluator, nothing is pre-written per scenario.
 */
export default function FailureDebugger({ test, result, config }: { test: TestCase; result: TestResult; config: EvaluatorConfig }) {
  if (result.status !== 'FAIL') return null
  const exp = test.expected
  const act = result.actual
  const checks = result.evaluation?.checks ?? []
  const expectedFailed = new Set(exp.failedRules ?? [])
  const unexpected = checks.filter((c) => c.result !== 'pass' && !expectedFailed.has(c.ruleId))
  const missing = checks.filter((c) => c.result === 'pass' && expectedFailed.has(c.ruleId))
  const notRun = [...expectedFailed].filter((id) => !checks.some((c) => c.ruleId === id))
  const rule = (id: string) => config.rules.find((r) => r.id === id)
  const steps: string[] = []
  if (act.outcome !== exp.outcome) steps.push(`The outcome was "${act.outcome}" but the scenario expected "${exp.outcome}".`)
  if (act.finalState !== exp.finalState) steps.push(`The job ended in ${act.finalState} but the scenario expected ${exp.finalState}.`)

  return (
    <Panel title={<span className="flex items-center gap-2"><Bug size={15} />Failure debugger</span>}>
      <div className="grid gap-4 text-[13px]">
        {steps.length > 0 && <ul className="grid gap-1 list-disc pl-5 text-muted">{steps.map((s) => <li key={s}>{s}</li>)}</ul>}

        {act.outcome === 'revert' && act.errorCode && (
          <div className="card-inner p-3"><div className="font-medium text-ink-2">The job model refused the action: <span className="mono">{act.errorCode}</span></div><p className="text-muted mt-1">{act.errorMessage}</p><p className="mt-1">{REVERT_HINT[act.errorCode] ?? 'See the error message above.'}</p></div>
        )}

        {unexpected.length > 0 && (
          <div><h4 className="eyebrow mb-2">Rules that failed but the scenario did not expect to fail</h4>
            <ul className="grid gap-2">{unexpected.map((c) => (
              <li key={c.ruleId} className="card-inner p-3 grid gap-1">
                <div><span className="badge badge-fail mr-2">{c.result}</span><b>{c.label}</b> <span className="mono text-xs text-subtle">{c.ruleId}</span></div>
                <div className="text-muted">{c.explanation}</div>
                <div className="text-muted">Expected <span className="mono">{JSON.stringify(c.expected)}</span>, saw <span className="mono">{JSON.stringify(c.actual)}</span></div>
                {rule(c.ruleId) && <div>The rule says: {describeRule(rule(c.ruleId)!)}</div>}
                <div className="text-subtle">Either the deliverable really breaks this rule (fix the input), the rule is stricter than intended (edit it in Evaluator Studio, type {RULE_DEFAULTS[c.type].label}), or the scenario should expect this failure (edit the scenario).</div>
              </li>))}</ul></div>
        )}

        {missing.length > 0 && (
          <div><h4 className="eyebrow mb-2">Rules the scenario expected to fail but that passed</h4>
            <ul className="grid gap-2">{missing.map((c) => (
              <li key={c.ruleId} className="card-inner p-3 grid gap-1">
                <div><span className="badge badge-pass mr-2">pass</span><b>{c.label}</b> <span className="mono text-xs text-subtle">{c.ruleId}</span></div>
                <div className="text-muted">{c.explanation}</div>
                {rule(c.ruleId) && <div>The rule says: {describeRule(rule(c.ruleId)!)}</div>}
                <div className="text-subtle">This rule is more lenient than the scenario assumes. It may be too weak (tighten it), or the input does not actually break it (fix the input).</div>
              </li>))}</ul></div>
        )}

        {notRun.length > 0 && <p className="text-muted">The scenario names rule(s) <span className="mono">{notRun.join(', ')}</span> that did not run{act.outcome === 'revert' ? ' (the job model refused the action before any rule ran)' : ' (the evaluator has no rule with that ID, so this scenario was written for a different rule set)'}.</p>}
        {unexpected.length === 0 && missing.length === 0 && notRun.length === 0 && act.outcome !== 'revert' && <p className="text-muted">Every rule behaved as expected, so the mismatch is in the outcome or final state above.</p>}
      </div>
    </Panel>
  )
}
