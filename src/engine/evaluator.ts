import { hashCanonical, sha256Hex } from './hash'
import { parseJson, runRule } from './rules'
import { validateEvaluatorConfig } from './schemas'
import type { EvalContext, EvaluationResult, EvaluatorConfig } from './types'

/** The hash that identifies an evaluator configuration's behaviour (ignores name, description and timestamps). */
export async function hashConfig(config: Pick<EvaluatorConfig, 'id' | 'version' | 'rules'>): Promise<string> {
  return hashCanonical({ id: config.id, version: config.version, rules: config.rules })
}

/**
 * Deterministic evaluation: same config + same context always yields the same result.
 * It checks declared, mechanical criteria only. It cannot establish that a deliverable is factually
 * correct or of good quality, and it never executes user-provided code.
 */
export async function evaluate(config: EvaluatorConfig, ctx: EvalContext): Promise<EvaluationResult> {
  const deliverableHash = await sha256Hex(ctx.rawDeliverable)
  const configHash = await hashConfig(config)
  const header = { deliverableHash, configHash, configVersion: config.version, evaluatorId: config.id }

  const validation = validateEvaluatorConfig(config)
  if (!validation.ok) {
    return {
      ...header,
      verdict: 'invalid_config',
      verdictReason: `Evaluator configuration is invalid: ${validation.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`,
      checks: [],
      passed: 0,
      failed: 0,
      errored: 0,
    }
  }

  const parsed = parseJson(ctx.rawDeliverable)
  const checks = []
  for (const rule of config.rules) checks.push(await runRule(rule, ctx, parsed))

  const passed = checks.filter((c) => c.result === 'pass').length
  const failed = checks.filter((c) => c.result === 'fail').length
  const errored = checks.filter((c) => c.result === 'error').length
  const allPass = failed === 0 && errored === 0
  const bad = checks.filter((c) => c.result !== 'pass').map((c) => c.label)

  return {
    ...header,
    verdict: allPass ? 'complete' : 'reject',
    verdictReason: allPass ? `All ${checks.length} deterministic checks passed.` : `${failed + errored} of ${checks.length} checks did not pass: ${bad.join(', ')}.`,
    checks,
    passed,
    failed,
    errored,
  }
}
