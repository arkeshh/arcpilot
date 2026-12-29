import { evaluate } from './evaluator'
import { sha256Hex, toBytes32 } from './hash'
import { applyAction, DEFAULT_MACHINE_OPTIONS } from './jobMachine'
import type {
  EvaluatorConfig,
  MachineOptions,
  SimActual,
  SimExpected,
  SuiteRun,
  TestCase,
  TestResult,
} from './types'
import { hashConfig } from './evaluator'
import { newId } from './hash'

/**
 * Execute one test case against an evaluator configuration by running the real evaluator and the
 * local state-machine model. Nothing in the result is hardcoded.
 */
export async function runTestCase(test: TestCase, config: EvaluatorConfig, options: MachineOptions = DEFAULT_MACHINE_OPTIONS): Promise<TestResult> {
  const t0 = performance.now()
  const { input } = test
  const job = input.job
  let actual: SimActual
  let evaluation: TestResult['evaluation']

  if (input.flow === 'expire') {
    const r = applyAction(job, 'claimRefund', input.caller, input.evaluatedAt, {}, options)
    actual = r.ok
      ? { outcome: 'refund', finalState: r.job.state, failedRules: [] }
      : { outcome: 'revert', finalState: job.state, failedRules: [], errorCode: r.code, errorMessage: r.message }
  } else if (input.priorEvaluations > 0) {
    actual = { outcome: 'revert', finalState: job.state, failedRules: [], errorCode: 'invalid_state', errorMessage: `Duplicate evaluation: ${input.priorEvaluations} evaluation(s) already recorded for this job.` }
  } else {
    // Dry-run `complete` first: it enforces caller role, Submitted state and expiry in one place.
    const gate = applyAction(job, 'complete', input.caller, input.evaluatedAt, {}, options)
    if (!gate.ok) {
      actual = { outcome: 'revert', finalState: job.state, failedRules: [], errorCode: gate.code, errorMessage: gate.message }
    } else {
      const declared = input.declaredHash === 'auto' ? await sha256Hex(input.rawDeliverable) : input.declaredHash === 'none' ? undefined : input.declaredHash
      evaluation = await evaluate(config, {
        rawDeliverable: input.rawDeliverable,
        declaredHash: declared,
        submittedAt: input.submittedAt,
        evaluatedAt: input.evaluatedAt,
        jobExpiredAt: job.expiredAt,
        metadata: input.metadata,
        files: input.files,
      })
      if (evaluation.verdict === 'invalid_config') {
        actual = { outcome: 'revert', finalState: job.state, failedRules: [], errorCode: 'invalid_config', errorMessage: evaluation.verdictReason }
      } else {
        const reason = toBytes32(evaluation.configHash)
        const action = evaluation.verdict === 'complete' ? 'complete' : 'reject'
        const applied = applyAction(job, action, input.caller, input.evaluatedAt, { reason }, options)
        const failedRules = evaluation.checks.filter((c) => c.result !== 'pass').map((c) => c.ruleId)
        actual = applied.ok
          ? { outcome: action, finalState: applied.job.state, failedRules }
          : { outcome: 'revert', finalState: job.state, failedRules, errorCode: applied.code, errorMessage: applied.message }
      }
    }
  }

  const mismatch = compareExpected(test.expected, actual)
  return {
    testId: test.id,
    testName: test.name,
    status: mismatch.length === 0 ? 'PASS' : 'FAIL',
    expected: test.expected,
    actual,
    failureReason: mismatch.length ? mismatch.join(' ') : undefined,
    evaluation,
    executedAt: new Date().toISOString(),
    durationMs: Math.round((performance.now() - t0) * 100) / 100,
  }
}

export function compareExpected(expected: SimExpected, actual: SimActual): string[] {
  const out: string[] = []
  if (expected.outcome !== actual.outcome) out.push(`Expected outcome "${expected.outcome}" but got "${actual.outcome}"${actual.errorMessage ? ` (${actual.errorMessage})` : ''}.`)
  if (expected.finalState !== actual.finalState) out.push(`Expected final state ${expected.finalState} but got ${actual.finalState}.`)
  if (expected.outcome === 'revert' && expected.errorCode && expected.errorCode !== actual.errorCode) out.push(`Expected error "${expected.errorCode}" but got "${actual.errorCode ?? 'none'}".`)
  if (expected.failedRules) {
    const e = [...expected.failedRules].sort().join(',')
    const a = [...actual.failedRules].sort().join(',')
    if (e !== a) out.push(`Expected failed rules [${e}] but got [${a}].`)
  }
  return out
}

export async function runSuite(name: string, tests: TestCase[], config: EvaluatorConfig, options?: MachineOptions, onResult?: (result: TestResult, done: number, total: number) => void): Promise<SuiteRun> {
  const t0 = performance.now()
  const startedAt = new Date().toISOString()
  const results: TestResult[] = []
  for (const t of tests) {
    const r = await runTestCase(t, config, options)
    results.push(r)
    onResult?.(r, results.length, tests.length)
  }
  return {
    id: newId('run'),
    suite: name,
    startedAt,
    durationMs: Math.round(performance.now() - t0),
    configId: config.id,
    configName: config.name,
    configVersion: config.version,
    configHash: await hashConfig(config),
    results,
  }
}
