import { useState } from 'react'
import { AlignLeft, Check, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { validateEvaluatorConfig } from '@/engine/schemas'
import type { EvaluatorConfig } from '@/engine/types'
import { Notice, safeJson } from '@/ui/primitives'

/** Advanced mode: edit the whole configuration as JSON. Nothing changes until Apply, and Apply refuses anything that does not validate. */
export default function JsonTab({ draft, saved, setDraft }: { draft: EvaluatorConfig; saved: EvaluatorConfig; setDraft: (c: EvaluatorConfig) => void }) {
  const current = JSON.stringify(draft, null, 2)
  const [text, setText] = useState(current)
  const [error, setError] = useState<string | null>(null)
  const edited = text !== current

  const apply = () => {
    const parsed = safeJson(text)
    if (!parsed.ok) return setError(`Not valid JSON: ${parsed.error}`)
    const v = validateEvaluatorConfig(parsed.value)
    if (!v.ok || !v.config) return setError(`${v.issues.length} problem${v.issues.length > 1 ? 's' : ''}. First: ${v.issues[0].path}: ${v.issues[0].message}`)
    setError(null)
    // The identity and version belong to the saved evaluator; editing them here would fork its history.
    setDraft({ ...v.config, id: saved.id, version: saved.version, createdAt: saved.createdAt })
    toast.success('JSON applied to the draft. Save to keep it.')
  }

  return (
    <div className="grid gap-3">
      <Notice title="Advanced mode">The identifier and version are managed by ArcPilot and are kept from the saved evaluator. The configuration is validated before it is applied; nothing here can run code.</Notice>
      <textarea
        className="input mono text-xs"
        rows={22}
        spellCheck={false}
        aria-label="Evaluator configuration JSON"
        aria-invalid={!!error}
        value={text}
        onChange={(e) => { setText(e.target.value); setError(null) }}
      />
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={!edited} onClick={apply}><Check size={15} />Apply JSON</button>
        <button
          className="btn"
          onClick={() => {
            const parsed = safeJson(text)
            if (!parsed.ok) return setError(`Cannot format: ${parsed.error}`)
            setText(JSON.stringify(parsed.value, null, 2))
            setError(null)
          }}
        ><AlignLeft size={15} />Format</button>
        <button className="btn btn-ghost" disabled={!edited} onClick={() => { setText(current); setError(null) }}><RotateCcw size={15} />Discard edits</button>
      </div>
    </div>
  )
}
