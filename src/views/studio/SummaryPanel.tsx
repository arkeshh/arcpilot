import { useEffect, useState } from 'react'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { describeRule } from '@/engine/describe'
import { hashConfig } from '@/engine/evaluator'
import { validateEvaluatorConfig } from '@/engine/schemas'
import type { EvaluatorConfig } from '@/engine/types'
import { CopyValue, Panel, fmtRel } from '@/ui/primitives'
import { RULE_GROUPS, groupOf } from './groups'

/** The configuration at a glance, always in step with the draft, plus the exact JSON that would be saved. */
export default function SummaryPanel({ draft, saved, dirty }: { draft: EvaluatorConfig; saved: EvaluatorConfig; dirty: boolean }) {
  const validation = validateEvaluatorConfig(draft)
  const [hash, setHash] = useState('')
  useEffect(() => {
    let live = true
    void hashConfig(draft).then((h) => live && setHash(h))
    return () => { live = false }
  }, [draft])
  const json = JSON.stringify(draft, null, 2)

  return (
    <div className="grid gap-4 content-start">
      <Panel title="Configuration summary">
        <dl className="grid grid-cols-[110px_1fr] gap-y-2.5 text-[13px] items-center">
          <dt className="text-subtle">Status</dt>
          <dd><span className={`badge ${validation.ok ? 'badge-pass' : 'badge-fail'}`}>{validation.ok ? 'Valid' : `${validation.issues.length} issue${validation.issues.length > 1 ? 's' : ''}`}</span>{dirty && <span className="badge badge-warn ml-2">Unsaved</span>}</dd>
          <dt className="text-subtle">Total rules</dt><dd className="tabular-nums">{draft.rules.length}</dd>
          <dt className="text-subtle">Version</dt><dd className="mono">v{saved.version}</dd>
          <dt className="text-subtle">Last saved</dt><dd>{fmtRel(saved.updatedAt)}</dd>
          <dt className="text-subtle">Config hash</dt><dd>{hash ? <CopyValue value={hash} /> : '…'}</dd>
        </dl>
        <div className="mt-3 pt-3 border-t border-line grid gap-1.5 text-[13px]">
          {RULE_GROUPS.map((g) => <div key={g.id} className="flex justify-between"><span className="text-muted">{g.label}</span><span className="tabular-nums text-ink-2">{draft.rules.filter((r) => groupOf(r.type).id === g.id).length}</span></div>)}
        </div>
      </Panel>
      <Panel title="In plain English">
        <ol className="grid gap-2.5 text-[13px] text-muted list-decimal pl-5">
          {draft.rules.map((r) => <li key={r.id}><span className="text-ink-2 font-medium">{r.label}.</span> {describeRule(r)}</li>)}
        </ol>
        <p className="text-xs text-subtle mt-3 pt-3 border-t border-line">Share this list with someone who does not read JSON so they can check what is enforced. It describes the rules, not whether a deliverable is good.</p>
      </Panel>
      <Panel
        title="JSON preview"
        aside={<button className="btn btn-ghost btn-sm" aria-label="Copy JSON" onClick={() => void navigator.clipboard.writeText(json).then(() => toast.success('JSON copied'), () => toast.error('Clipboard unavailable'))}><Copy size={14} />Copy</button>}
      >
        <pre className="mono text-[11.5px] leading-relaxed card-inner p-3 overflow-auto max-h-[360px] whitespace-pre-wrap break-words">{json}</pre>
      </Panel>
    </div>
  )
}
