import { useEffect, useState } from 'react'
import { Play } from 'lucide-react'
import { evaluate, hashConfig } from '@/engine/evaluator'
import { sha256Hex } from '@/engine/hash'
import { suiteStats } from '@/engine/reports'
import { BUILTIN_SCENARIOS, SAMPLE_BASE_TIME, VALID_REPORT } from '@/engine/scenarios'
import { validateEvaluatorConfig } from '@/engine/schemas'
import { runSuite } from '@/engine/simulate'
import type { EvaluationResult, EvaluatorConfig, SuiteRun } from '@/engine/types'
import { getState } from '@/store/store'
import { Code, CopyValue, Field, Notice, StatusBadge } from '@/ui/primitives'
import RuleResults from '@/ui/RuleResults'

export default function PreviewTab({ draft }: { draft: EvaluatorConfig }) {
  const validation = validateEvaluatorConfig(draft)
  const [hash, setHash] = useState('')
  const [raw, setRaw] = useState(VALID_REPORT)
  const [declared, setDeclared] = useState<'auto' | 'none'>('auto')
  const [submitH, setSubmitH] = useState(1)
  const [evalH, setEvalH] = useState(2)
  const [expiryH, setExpiryH] = useState(48)
  const [result, setResult] = useState<EvaluationResult | null>(null)
  const [suite, setSuite] = useState<SuiteRun | null>(null)

  useEffect(() => {
    let live = true
    void hashConfig(draft).then((h) => live && setHash(h))
    return () => {
      live = false
    }
  }, [draft])

  const run = async () => {
    const r = await evaluate(draft, {
      rawDeliverable: raw,
      declaredHash: declared === 'auto' ? await sha256Hex(raw) : undefined,
      submittedAt: SAMPLE_BASE_TIME + submitH * 3600,
      evaluatedAt: SAMPLE_BASE_TIME + evalH * 3600,
      jobExpiredAt: SAMPLE_BASE_TIME + expiryH * 3600,
    })
    setResult(r)
  }

  return (
    <div className="grid gap-4">
      <div className="card p-4 grid gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="eyebrow">Live configuration preview</div>
          <span className={`badge ${validation.ok ? 'badge-pass' : 'badge-fail'}`}>{validation.ok ? 'VALID' : `${validation.issues.length} ISSUE(S)`}</span>
          {hash && <span className="flex items-center gap-1.5 text-xs text-subtle">config hash <CopyValue value={hash} /></span>}
        </div>
        {!validation.ok && (
          <ul className="text-sm text-danger list-disc pl-5">
            {validation.issues.map((i, n) => <li key={n}><span className="mono">{i.path}</span>: {i.message}</li>)}
          </ul>
        )}
        <Code maxH="max-h-72">{JSON.stringify(draft, null, 2)}</Code>
      </div>

      <div className="card p-4 grid gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="eyebrow">Test cases against this draft</div>
          <button className="btn btn-sm" onClick={() => void runSuite('Studio draft', [...BUILTIN_SCENARIOS, ...getState().customTests], draft).then(setSuite)}><Play size={14} /> Run all {BUILTIN_SCENARIOS.length + getState().customTests.length} tests</button>
          {suite && <span className="text-sm text-muted">{suiteStats(suite).passed} passed, {suiteStats(suite).failed} failed in {suite.durationMs} ms</span>}
        </div>
        {suite && (
          <div className="grid gap-1.5">
            {suite.results.map((r) => (
              <div key={r.testId} className="flex flex-wrap items-center gap-2 text-sm">
                <StatusBadge status={r.status} /> <span>{r.testName}</span>
                {r.failureReason && <span className="text-xs text-danger">{r.failureReason}</span>}
              </div>
            ))}
            <p className="text-xs text-subtle mt-1">Built-in scenarios assume the rule IDs of the API Research Report template; a draft with other IDs will fail some of them. Use the Simulation Lab to author your own cases.</p>
          </div>
        )}
      </div>

      <div className="card p-4 grid gap-4">
        <div>
          <div className="eyebrow">Quick evaluation</div>
          <p className="text-sm text-muted mt-1">Run this draft against a deliverable you paste. Times are hours after job creation of a sample job.</p>
        </div>
        <Field label="Deliverable (raw text)">
          <textarea className="input mono text-xs" rows={8} spellCheck={false} value={raw} onChange={(e) => setRaw(e.target.value)} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Declared hash">
            <select className="input" value={declared} onChange={(e) => setDeclared(e.target.value as 'auto' | 'none')}>
              <option value="auto">Correct SHA-256</option>
              <option value="none">None declared</option>
            </select>
          </Field>
          <Field label="Submitted at (h)"><input className="input" type="number" value={submitH} onChange={(e) => setSubmitH(Number(e.target.value))} /></Field>
          <Field label="Evaluated at (h)"><input className="input" type="number" value={evalH} onChange={(e) => setEvalH(Number(e.target.value))} /></Field>
          <Field label="Job expires at (h)"><input className="input" type="number" value={expiryH} onChange={(e) => setExpiryH(Number(e.target.value))} /></Field>
        </div>
        <div><button className="btn btn-primary" onClick={() => void run()}><Play size={16} /> Evaluate</button></div>
        {result && (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <StatusBadge status={result.verdict === 'complete' ? 'PASS' : 'FAIL'} />
              <span className="text-sm text-muted">Verdict: <b className="text-ink">{result.verdict}</b>. {result.verdictReason}</span>
            </div>
            <RuleResults checks={result.checks} />
          </div>
        )}
        <Notice>Deterministic checks only verify declared, mechanical criteria. They do not establish factual accuracy or subjective quality.</Notice>
      </div>
    </div>
  )
}
