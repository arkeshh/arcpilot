#!/usr/bin/env bun
/**
 * ArcPilot CLI. Same engine as the web app, no network access.
 *
 *   bun run cli list-templates
 *   bun run cli validate-config evaluator.json
 *   bun run cli evaluate --config evaluator.json --deliverable report.json --evidence evidence.json
 *   bun run cli run-suite --config evaluator.json --builtin --junit junit.xml --baseline last-run.json --out run.json
 *   bun run cli verify-evidence evidence.json
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import {
  BUILTIN_SCENARIOS,
  TEMPLATES,
  buildEvidence,
  compareRuns,
  evaluate,
  getTemplate,
  runSuite,
  sha256Hex,
  suiteStats,
  toJUnit,
  toMarkdown,
  validateEvaluatorConfig,
  verifyEvidence,
  type EvaluatorConfig,
  type SuiteRun,
  type TestCase,
} from '../src/engine'

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8')) as unknown
const out = (s: string) => process.stdout.write(s + '\n')
const die = (s: string, code = 2): never => {
  process.stderr.write(`arcpilot: ${s}\n`)
  return process.exit(code)
}

function loadConfig(path?: string, template?: string): EvaluatorConfig {
  if (template) {
    const t = getTemplate(template)
    if (!t) die(`unknown template "${template}". Run list-templates.`)
    return t!.build()
  }
  if (!path) return die('provide --config <file> or --template <id>')
  const v = validateEvaluatorConfig(readJson(path))
  if (!v.ok || !v.config) {
    for (const i of v.issues) process.stderr.write(`  ${i.path}: ${i.message}\n`)
    return die('invalid evaluator configuration', 1)
  }
  return v.config
}

const HELP = `ArcPilot CLI
  list-templates
  validate-config <file>
  evaluate --config <file>|--template <id> --deliverable <file> [--declared-hash <hex>|auto|none]
           [--submitted-at <unix>] [--evaluated-at <unix>] [--job-expiry <unix>] [--metadata <file>]
           [--job-id <id>] [--evidence <out.json>]
  run-suite --config <file>|--template <id> [--builtin] [--tests <file.json>] [--baseline <run.json>]
            [--out <run.json>] [--junit <file>] [--markdown <file>]
  verify-evidence <file>`

async function main() {
  const [cmd, ...rest] = process.argv.slice(2)
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      config: { type: 'string' }, template: { type: 'string' }, deliverable: { type: 'string' }, 'declared-hash': { type: 'string' },
      'submitted-at': { type: 'string' }, 'evaluated-at': { type: 'string' }, 'job-expiry': { type: 'string' }, metadata: { type: 'string' },
      'job-id': { type: 'string' }, evidence: { type: 'string' }, builtin: { type: 'boolean' }, tests: { type: 'string' },
      baseline: { type: 'string' }, out: { type: 'string' }, junit: { type: 'string' }, markdown: { type: 'string' },
    },
  })

  switch (cmd) {
    case 'list-templates':
      for (const t of TEMPLATES) out(`${t.id}\t${t.name}`)
      return
    case 'validate-config': {
      if (!positionals[0]) return die('usage: validate-config <file>')
      const v = validateEvaluatorConfig(readJson(positionals[0]))
      if (v.ok) return out(`valid: ${v.config!.name} (${v.config!.rules.length} rules)`)
      for (const i of v.issues) out(`  ${i.path}: ${i.message}`)
      return process.exit(1)
    }
    case 'evaluate': {
      const config = loadConfig(values.config, values.template)
      if (!values.deliverable) return die('provide --deliverable <file>')
      const raw = readFileSync(values.deliverable, 'utf8')
      const now = Math.floor(Date.now() / 1000)
      const dh = values['declared-hash']
      const result = await evaluate(config, {
        rawDeliverable: raw,
        declaredHash: dh === 'none' ? undefined : !dh || dh === 'auto' ? await sha256Hex(raw) : dh,
        submittedAt: Number(values['submitted-at'] ?? now),
        evaluatedAt: Number(values['evaluated-at'] ?? now),
        jobExpiredAt: Number(values['job-expiry'] ?? now + 48 * 3600),
        metadata: values.metadata ? (readJson(values.metadata) as Record<string, unknown>) : undefined,
      })
      out(`verdict: ${result.verdict}\n${result.verdictReason}`)
      for (const c of result.checks) out(`  [${c.result.toUpperCase()}] ${c.ruleId} ${c.label}: ${c.explanation}`)
      if (values.evidence) {
        const bundle = await buildEvidence({ evaluation: result, jobId: values['job-id'] ?? 'cli', source: 'cli' })
        writeFileSync(values.evidence, JSON.stringify(bundle, null, 2))
        out(`evidence written to ${values.evidence} (integrity ${bundle.integrity.hash})`)
      }
      return process.exit(result.verdict === 'complete' ? 0 : 1)
    }
    case 'run-suite': {
      const config = loadConfig(values.config, values.template)
      const tests: TestCase[] = []
      if (values.builtin || !values.tests) tests.push(...BUILTIN_SCENARIOS)
      if (values.tests) tests.push(...(readJson(values.tests) as TestCase[]))
      const run = await runSuite('cli', tests, config)
      const s = suiteStats(run)
      for (const r of run.results) out(`[${r.status}] ${r.testName}${r.failureReason ? `: ${r.failureReason}` : ''}`)
      out(`${s.passed}/${s.total} passed in ${s.durationMs} ms`)
      let regressed = false
      if (values.baseline) {
        const rep = compareRuns(readJson(values.baseline) as SuiteRun, run)
        out(`vs baseline: ${rep.regressions.length} regression(s), ${rep.fixed.length} fixed, ${rep.newTests.length} new`)
        regressed = rep.regressions.length > 0
        for (const id of rep.regressions) out(`  regression: ${id}`)
      }
      if (values.out) writeFileSync(values.out, JSON.stringify(run, null, 2))
      if (values.junit) writeFileSync(values.junit, toJUnit(run))
      if (values.markdown) writeFileSync(values.markdown, toMarkdown(run))
      return process.exit(s.failed > 0 || regressed ? 1 : 0)
    }
    case 'verify-evidence': {
      if (!positionals[0]) return die('usage: verify-evidence <file>')
      const v = await verifyEvidence(readJson(positionals[0]))
      if (!v.schemaOk) {
        for (const i of v.schemaIssues) out(`  schema: ${i}`)
        return process.exit(1)
      }
      out(`integrity: ${v.integrityOk ? 'OK' : 'FAILED'} (stored ${v.expectedHash}, recomputed ${v.actualHash})`)
      for (const i of v.consistencyIssues) out(`  consistency: ${i}`)
      out(`signature: ${v.signature.present ? (v.signature.valid ? `VALID, signer ${v.signature.signer}` : `INVALID (${v.signature.reason})`) : 'none (unsigned)'}`)
      out('Note: integrity is not authenticity, and neither proves the deliverable is correct. A signature proves control of one key, not who owns it.')
      return process.exit(v.ok ? 0 : 1)
    }
    default:
      out(HELP)
      return process.exit(cmd ? 2 : 0)
  }
}

main().catch((e: unknown) => die(e instanceof Error ? e.message : String(e), 1))
