import { useState } from 'react'
import { Save, X } from 'lucide-react'
import { newId } from '@/engine/hash'
import { SAMPLE_BASE_TIME, VALID_REPORT, sampleJob } from '@/engine/scenarios'
import type { ErrorCode, JobState, Role, SimOutcome, TestCase } from '@/engine/types'
import { Field, safeJson } from '@/ui/primitives'

const H = 3600
const STATES: JobState[] = ['Open', 'Funded', 'Submitted', 'Completed', 'Rejected', 'Expired']
const OUTCOMES: SimOutcome[] = ['complete', 'reject', 'revert', 'refund']
const CODES: ErrorCode[] = ['invalid_state', 'unauthorized', 'expired', 'not_expired', 'invalid_config']

export function blankTest(): TestCase {
  return {
    id: newId('t'),
    name: 'New test case',
    description: '',
    tags: ['custom'],
    input: {
      job: sampleJob('Submitted'),
      rawDeliverable: VALID_REPORT,
      declaredHash: 'auto',
      submittedAt: SAMPLE_BASE_TIME + H,
      evaluatedAt: SAMPLE_BASE_TIME + 2 * H,
      caller: 'evaluator',
      priorEvaluations: 0,
      flow: 'evaluate',
    },
    expected: { outcome: 'complete', finalState: 'Completed', failedRules: [] },
  }
}

export default function TestCaseEditor({ initial, onSave, onCancel }: { initial: TestCase; onSave: (t: TestCase) => void; onCancel: () => void }) {
  const i = initial.input
  const [name, setName] = useState(initial.name)
  const [description, setDescription] = useState(initial.description)
  const [state, setState] = useState<JobState>(i.job.state)
  const [caller, setCaller] = useState<Role>(i.caller)
  const [flow, setFlow] = useState(i.flow)
  const [raw, setRaw] = useState(i.rawDeliverable)
  const [declMode, setDeclMode] = useState<'auto' | 'none' | 'custom'>(i.declaredHash === 'auto' ? 'auto' : i.declaredHash === 'none' ? 'none' : 'custom')
  const [declCustom, setDeclCustom] = useState(i.declaredHash === 'auto' || i.declaredHash === 'none' ? '' : i.declaredHash)
  const [submitH, setSubmitH] = useState((i.submittedAt - SAMPLE_BASE_TIME) / H)
  const [evalH, setEvalH] = useState((i.evaluatedAt - SAMPLE_BASE_TIME) / H)
  const [expiryH, setExpiryH] = useState((i.job.expiredAt - SAMPLE_BASE_TIME) / H)
  const [prior, setPrior] = useState(i.priorEvaluations)
  const [meta, setMeta] = useState(i.metadata ? JSON.stringify(i.metadata) : '')
  const [outcome, setOutcome] = useState<SimOutcome>(initial.expected.outcome)
  const [finalState, setFinalState] = useState<JobState>(initial.expected.finalState)
  const [failed, setFailed] = useState((initial.expected.failedRules ?? []).join(', '))
  const [code, setCode] = useState<ErrorCode | ''>(initial.expected.errorCode ?? '')
  const metaParsed = meta.trim() ? safeJson(meta) : { ok: true as const, value: undefined }

  const save = () => {
    if (!metaParsed.ok) return
    const t: TestCase = {
      ...initial,
      name: name.trim() || 'Untitled test',
      description,
      builtin: false,
      input: {
        ...i,
        job: { ...i.job, state, expiredAt: SAMPLE_BASE_TIME + expiryH * H },
        rawDeliverable: raw,
        declaredHash: declMode === 'custom' ? declCustom.trim() : declMode,
        submittedAt: SAMPLE_BASE_TIME + submitH * H,
        evaluatedAt: SAMPLE_BASE_TIME + evalH * H,
        caller,
        flow,
        priorEvaluations: prior,
        metadata: metaParsed.value as Record<string, unknown> | undefined,
      },
      expected: {
        outcome,
        finalState,
        failedRules: outcome === 'complete' || outcome === 'reject' ? failed.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
        errorCode: outcome === 'revert' ? code || undefined : undefined,
      },
    }
    onSave(t)
  }

  return (
    <div className="card p-4 grid gap-4" role="form" aria-label="Test case editor">
      <div className="flex items-center justify-between">
        <div className="eyebrow">{initial.builtin === false || initial.id.startsWith('t_') ? 'Edit test case' : 'Test case'}</div>
        <button className="btn btn-ghost btn-sm" aria-label="Cancel" onClick={onCancel}><X size={16} /></button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Description"><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Job state"><select className="input" value={state} onChange={(e) => setState(e.target.value as JobState)}>{STATES.map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Caller role"><select className="input" value={caller} onChange={(e) => setCaller(e.target.value as Role)}>{(['client', 'provider', 'evaluator', 'stranger'] as Role[]).map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Flow"><select className="input" value={flow} onChange={(e) => setFlow(e.target.value as 'evaluate' | 'expire')}><option value="evaluate">Evaluate submission</option><option value="expire">Claim refund after expiry</option></select></Field>
        <Field label="Prior evaluations"><input className="input" type="number" min={0} value={prior} onChange={(e) => setPrior(Math.max(0, Number(e.target.value)))} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Submitted at (hours)"><input className="input" type="number" step="0.5" value={submitH} onChange={(e) => setSubmitH(Number(e.target.value))} /></Field>
        <Field label="Evaluated at (hours)"><input className="input" type="number" step="0.5" value={evalH} onChange={(e) => setEvalH(Number(e.target.value))} /></Field>
        <Field label="Job expires at (hours)" hint="Hours after job creation"><input className="input" type="number" step="0.5" value={expiryH} onChange={(e) => setExpiryH(Number(e.target.value))} /></Field>
      </div>
      <Field label="Deliverable (raw text)"><textarea className="input mono text-xs" rows={8} spellCheck={false} value={raw} onChange={(e) => setRaw(e.target.value)} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Declared SHA-256">
          <select className="input" value={declMode} onChange={(e) => setDeclMode(e.target.value as 'auto' | 'none' | 'custom')}>
            <option value="auto">Correct hash of the deliverable</option><option value="none">None declared</option><option value="custom">A specific value</option>
          </select>
        </Field>
        {declMode === 'custom' && <Field label="Declared value"><input className="input mono" value={declCustom} onChange={(e) => setDeclCustom(e.target.value)} /></Field>}
        <Field label="Submission metadata (JSON, optional)" hint={metaParsed.ok ? undefined : metaParsed.error}><input className="input mono" value={meta} aria-invalid={!metaParsed.ok} onChange={(e) => setMeta(e.target.value)} /></Field>
      </div>
      <div className="card-inner p-3 grid gap-3">
        <div className="eyebrow">Expected result</div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Outcome"><select className="input" value={outcome} onChange={(e) => setOutcome(e.target.value as SimOutcome)}>{OUTCOMES.map((o) => <option key={o}>{o}</option>)}</select></Field>
          <Field label="Final job state"><select className="input" value={finalState} onChange={(e) => setFinalState(e.target.value as JobState)}>{STATES.map((s) => <option key={s}>{s}</option>)}</select></Field>
          {(outcome === 'complete' || outcome === 'reject') && <Field label="Failed rule IDs" hint="Comma separated; empty means none"><input className="input mono" value={failed} onChange={(e) => setFailed(e.target.value)} /></Field>}
          {outcome === 'revert' && <Field label="Error code"><select className="input" value={code} onChange={(e) => setCode(e.target.value as ErrorCode)}><option value="">Any</option>{CODES.map((c) => <option key={c}>{c}</option>)}</select></Field>}
        </div>
      </div>
      <div className="flex gap-2"><button className="btn btn-primary" disabled={!metaParsed.ok} onClick={save}><Save size={16} /> Save test case</button><button className="btn" onClick={onCancel}>Cancel</button></div>
    </div>
  )
}
