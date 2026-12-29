import { Copy, FileCheck2, Pencil, Play, Trash2 } from 'lucide-react'
import { fmtUnix, StatusBadge, Code, fmtTime } from '@/ui/primitives'
import RuleResults from '@/ui/RuleResults'
import { SAMPLE_BASE_TIME } from '@/engine/scenarios'
import type { SimActual, SimExpected, TestCase, TestResult } from '@/engine/types'

const line = (e: SimExpected | SimActual) => {
  const parts = [`outcome ${e.outcome}`, `final state ${e.finalState}`]
  if ('errorCode' in e && e.errorCode) parts.push(`error ${e.errorCode}`)
  if (e.failedRules && e.failedRules.length) parts.push(`failed rules ${e.failedRules.join(', ')}`)
  return parts.join(' · ')
}

interface Props {
  test: TestCase
  result?: TestResult
  onRun: () => void
  onEdit: () => void
  onDuplicate: () => void
  onDelete?: () => void
  onEvidence: () => void
}

export default function ResultDetail({ test, result, onRun, onEdit, onDuplicate, onDelete, onEvidence }: Props) {
  const i = test.input
  return (
    <div className="card p-4 grid gap-4 content-start">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="display text-lg font-semibold">{test.name}</h2>
          <p className="text-sm text-muted mt-1 text-pretty">{test.description || 'No description.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-sm btn-primary" onClick={onRun}><Play size={14} /> Run scenario</button>
          <button className="btn btn-sm" onClick={onEdit} disabled={test.builtin}><Pencil size={14} /> Edit</button>
          <button className="btn btn-sm" onClick={onDuplicate}><Copy size={14} /> Duplicate</button>
          {onDelete && <button className="btn btn-sm" aria-label="Delete test" onClick={onDelete}><Trash2 size={14} /></button>}
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="card-inner p-3 text-sm grid gap-1">
          <div className="eyebrow">Test input</div>
          <div>Job state <b>{i.job.state}</b> · caller <b>{i.caller}</b> · flow <b>{i.flow}</b></div>
          <div className="text-muted">Submitted {fmtUnix(i.submittedAt)} ({(i.submittedAt - SAMPLE_BASE_TIME) / 3600}h)</div>
          <div className="text-muted">Evaluated {fmtUnix(i.evaluatedAt)} ({(i.evaluatedAt - SAMPLE_BASE_TIME) / 3600}h)</div>
          <div className="text-muted">Job expires {fmtUnix(i.job.expiredAt)} · declared hash: {i.declaredHash.length > 12 ? 'custom value' : i.declaredHash}</div>
          {i.priorEvaluations > 0 && <div className="text-muted">Prior evaluations: {i.priorEvaluations}</div>}
        </div>
        <div className="grid gap-2">
          <div className="card-inner p-3 text-sm"><div className="eyebrow mb-1">Expected</div>{line(test.expected)}</div>
          <div className="card-inner p-3 text-sm">
            <div className="eyebrow mb-1">Actual</div>
            {result ? line(result.actual) : <span className="text-subtle">Not run yet</span>}
          </div>
        </div>
      </div>

      <div>
        <div className="eyebrow mb-1.5">Deliverable</div>
        <Code maxH="max-h-44">{i.rawDeliverable || '(empty)'}</Code>
      </div>

      {result && (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={result.status} />
            <span className="text-xs text-subtle">Executed {fmtTime(result.executedAt)} in {result.durationMs} ms</span>
            {result.evaluation && <button className="btn btn-sm ml-auto" onClick={onEvidence}><FileCheck2 size={14} /> Generate evidence bundle</button>}
          </div>
          {result.failureReason && <div className="card-inner p-3 text-sm text-danger">{result.failureReason}</div>}
          {result.actual.errorMessage && <div className="card-inner p-3 text-sm text-muted"><b className="text-ink">Model response:</b> {result.actual.errorMessage}</div>}
          {result.evaluation ? (
            <div>
              <div className="eyebrow mb-1.5">Individual rule results</div>
              <RuleResults checks={result.evaluation.checks} />
            </div>
          ) : (
            <p className="text-sm text-muted">The evaluator did not run: the job state machine refused the action first, so there are no rule results.</p>
          )}
        </div>
      )}
    </div>
  )
}
