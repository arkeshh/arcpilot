import { canonicalize } from './hash'
import type { EvaluatorConfig, Rule, SuiteRun } from './types'

export interface SuiteStats {
  total: number
  passed: number
  failed: number
  passRate: number
  durationMs: number
}

export function suiteStats(run: SuiteRun): SuiteStats {
  const total = run.results.length
  const passed = run.results.filter((r) => r.status === 'PASS').length
  return { total, passed, failed: total - passed, passRate: total === 0 ? 0 : passed / total, durationMs: run.durationMs }
}

export interface RegressionReport {
  regressions: string[]
  fixed: string[]
  stillFailing: string[]
  newTests: string[]
  removedTests: string[]
  unchanged: number
}

/** Compare a run against a baseline run, test by test. A regression is PASS in the baseline and FAIL now. */
export function compareRuns(baseline: SuiteRun, current: SuiteRun): RegressionReport {
  const base = new Map(baseline.results.map((r) => [r.testId, r]))
  const cur = new Map(current.results.map((r) => [r.testId, r]))
  const rep: RegressionReport = { regressions: [], fixed: [], stillFailing: [], newTests: [], removedTests: [], unchanged: 0 }
  for (const [id, r] of cur) {
    const b = base.get(id)
    if (!b) rep.newTests.push(id)
    else if (b.status === 'PASS' && r.status === 'FAIL') rep.regressions.push(id)
    else if (b.status === 'FAIL' && r.status === 'PASS') rep.fixed.push(id)
    else if (b.status === 'FAIL' && r.status === 'FAIL') rep.stillFailing.push(id)
    else rep.unchanged += 1
  }
  for (const id of base.keys()) if (!cur.has(id)) rep.removedTests.push(id)
  return rep
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** JUnit XML so any CI system can show ArcPilot results natively. */
export function toJUnit(run: SuiteRun): string {
  const s = suiteStats(run)
  const cases = run.results
    .map((r) => {
      const body = r.status === 'FAIL' ? `<failure message="${esc(r.failureReason ?? 'failed')}"/>` : ''
      return `    <testcase classname="${esc(run.suite)}" name="${esc(r.testName)}" time="${(r.durationMs / 1000).toFixed(3)}">${body}</testcase>`
    })
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>\n  <testsuite name="${esc(run.suite)}" tests="${s.total}" failures="${s.failed}" time="${(s.durationMs / 1000).toFixed(3)}" timestamp="${run.startedAt}">\n${cases}\n  </testsuite>\n</testsuites>\n`
}

export function toMarkdown(run: SuiteRun, regression?: RegressionReport): string {
  const s = suiteStats(run)
  const lines = [
    `# ArcPilot test report: ${run.suite}`,
    '',
    `- Started: ${run.startedAt}`,
    `- Evaluator: ${run.configName} v${run.configVersion} (${run.configHash})`,
    `- Total ${s.total}, passed ${s.passed}, failed ${s.failed}, pass rate ${(s.passRate * 100).toFixed(1)}%, duration ${s.durationMs} ms`,
  ]
  if (regression) lines.push(`- Regressions vs baseline: ${regression.regressions.length}, fixed: ${regression.fixed.length}`)
  lines.push('', '| Test | Status | Expected | Actual | Reason |', '|---|---|---|---|---|')
  for (const r of run.results) lines.push(`| ${r.testName} | ${r.status} | ${r.expected.outcome}/${r.expected.finalState} | ${r.actual.outcome}/${r.actual.finalState} | ${(r.failureReason ?? '').replace(/\|/g, '\\|')} |`)
  return lines.join('\n') + '\n'
}

export interface ConfigDiff {
  kind: 'added' | 'removed' | 'changed'
  ruleId: string
  label: string
  before?: Rule
  after?: Rule
}

/** Structural diff between two versions of an evaluator configuration. */
export function diffConfigs(a: EvaluatorConfig, b: EvaluatorConfig): ConfigDiff[] {
  const out: ConfigDiff[] = []
  const am = new Map(a.rules.map((r) => [r.id, r]))
  const bm = new Map(b.rules.map((r) => [r.id, r]))
  for (const [id, r] of bm) {
    const prev = am.get(id)
    if (!prev) out.push({ kind: 'added', ruleId: id, label: r.label, after: r })
    else if (canonicalize({ t: prev.type, c: prev.config, l: prev.label }) !== canonicalize({ t: r.type, c: r.config, l: r.label })) out.push({ kind: 'changed', ruleId: id, label: r.label, before: prev, after: r })
  }
  for (const [id, r] of am) if (!bm.has(id)) out.push({ kind: 'removed', ruleId: id, label: r.label, before: r })
  return out
}
