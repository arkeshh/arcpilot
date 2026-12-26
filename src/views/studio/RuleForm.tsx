import { useState } from 'react'
import type { Rule } from '@/engine/types'
import { Field } from '@/ui/primitives'

type Cfg = Record<string, unknown>
interface Props {
  rule: Rule
  onChange: (config: Cfg) => void
}

const csv = (v: unknown) => (Array.isArray(v) ? v.join(', ') : '')
const toList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown) => (typeof v === 'number' ? String(v) : '')

function JsonField({ label, value, onChange, hint, rows = 6 }: { label: string; value: unknown; onChange: (v: unknown) => void; hint?: string; rows?: number }) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2))
  const [err, setErr] = useState<string | null>(null)
  return (
    <Field label={label} hint={err ?? hint}>
      <textarea
        className="input mono text-xs"
        rows={rows}
        spellCheck={false}
        value={text}
        aria-invalid={err !== null}
        onChange={(e) => {
          setText(e.target.value)
          try {
            onChange(JSON.parse(e.target.value))
            setErr(null)
          } catch (x) {
            setErr(`Invalid JSON: ${x instanceof Error ? x.message : 'parse error'}`)
          }
        }}
      />
    </Field>
  )
}

export default function RuleForm({ rule, onChange }: Props) {
  const c = rule.config as Cfg
  const set = (patch: Cfg) => onChange({ ...c, ...patch })
  const grid = 'grid gap-3 sm:grid-cols-2'

  switch (rule.type) {
    case 'json_schema':
      return <JsonField label="JSON Schema" value={c.schema ?? {}} rows={9} hint="Self-contained schema only. Remote $ref is blocked." onChange={(v) => set({ schema: v })} />
    case 'required_fields':
      return (
        <Field label="Required field paths" hint="Comma separated. Use dots or [n] for nesting, e.g. sources[0].url">
          <input className="input mono" value={csv(c.fields)} onChange={(e) => set({ fields: toList(e.target.value) })} />
        </Field>
      )
    case 'min_array_items':
      return (
        <div className={grid}>
          <Field label="Array path"><input className="input mono" value={str(c.path)} onChange={(e) => set({ path: e.target.value })} /></Field>
          <Field label="Minimum items"><input className="input" type="number" min={0} value={num(c.min)} onChange={(e) => set({ min: Math.max(0, Math.floor(Number(e.target.value))) })} /></Field>
        </div>
      )
    case 'file_manifest':
      return (
        <div className="grid gap-3">
          <div className={grid}>
            <Field label="Manifest path" hint="Array of { path, sha256 }"><input className="input mono" value={str(c.path)} onChange={(e) => set({ path: e.target.value })} /></Field>
            <Field label="Required files" hint="Comma separated"><input className="input mono" value={csv(c.requiredFiles)} onChange={(e) => set({ requiredFiles: toList(e.target.value) })} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink-2 min-h-[44px]">
            <input type="checkbox" checked={c.requireHashes !== false} onChange={(e) => set({ requireHashes: e.target.checked })} />
            Every entry must carry a 64-hex SHA-256
          </label>
        </div>
      )
    case 'sha256_match':
      return (
        <div className={grid}>
          <Field label="Compare against">
            <select className="input" value={str(c.source) || 'declared'} onChange={(e) => set({ source: e.target.value })}>
              <option value="declared">Hash declared by the provider</option>
              <option value="fixed">A fixed hash</option>
            </select>
          </Field>
          {c.source === 'fixed' && (
            <Field label="Expected SHA-256"><input className="input mono" value={str(c.expectedHash)} onChange={(e) => set({ expectedHash: e.target.value })} /></Field>
          )}
        </div>
      )
    case 'file_format':
      return (
        <div className={grid}>
          <Field label="Raw deliverable format">
            <select className="input" value={str(c.rawFormat)} onChange={(e) => set({ rawFormat: e.target.value || undefined })}>
              <option value="">Not checked</option>
              <option value="json">JSON</option>
              <option value="csv">CSV</option>
              <option value="markdown">Markdown</option>
              <option value="text">Text</option>
            </select>
          </Field>
          <Field label="Manifest path (optional)"><input className="input mono" value={str(c.manifestPath)} onChange={(e) => set({ manifestPath: e.target.value || undefined })} /></Field>
          <Field label="Allowed extensions" hint="Comma separated, e.g. md, json"><input className="input mono" value={csv(c.allowedExtensions)} onChange={(e) => set({ allowedExtensions: toList(e.target.value) })} /></Field>
        </div>
      )
    case 'expected_value':
      return (
        <div className="grid gap-3">
          <div className={grid}>
            <Field label="Field path"><input className="input mono" value={str(c.path)} onChange={(e) => set({ path: e.target.value })} /></Field>
            <Field label="Operator">
              <select className="input" value={str(c.operator)} onChange={(e) => set({ operator: e.target.value })}>
                {['equals', 'not_equals', 'contains', 'starts_with', 'gte', 'lte', 'one_of'].map((o) => <option key={o}>{o}</option>)}
              </select>
            </Field>
          </div>
          <JsonField label="Expected value (JSON)" value={c.value ?? ''} rows={2} onChange={(v) => set({ value: v })} />
        </div>
      )
    case 'deadline':
      return (
        <div className={grid}>
          <Field label="Mode">
            <select className="input" value={str(c.mode) || 'before_expiry'} onChange={(e) => set({ mode: e.target.value })}>
              <option value="before_expiry">Relative to job expiry</option>
              <option value="absolute">Absolute unix timestamp</option>
            </select>
          </Field>
          {c.mode === 'absolute' ? (
            <Field label="Deadline (unix seconds)"><input className="input mono" type="number" value={num(c.deadline)} onChange={(e) => set({ deadline: Math.floor(Number(e.target.value)) })} /></Field>
          ) : (
            <Field label="Seconds before expiry" hint="86400 = submit at least 24h before expiry"><input className="input mono" type="number" min={0} value={num(c.secondsBeforeExpiry)} onChange={(e) => set({ secondsBeforeExpiry: Math.max(0, Math.floor(Number(e.target.value))) })} /></Field>
          )}
        </div>
      )
    case 'job_expiry':
      return (
        <Field label="Minimum buffer before expiry (seconds)" hint="Evaluation must happen at least this long before the job expires">
          <input className="input mono" type="number" min={0} value={num(c.minBufferSeconds ?? 0)} onChange={(e) => set({ minBufferSeconds: Math.max(0, Math.floor(Number(e.target.value))) })} />
        </Field>
      )
    case 'submission_metadata':
      return (
        <div className={grid}>
          <Field label="Required metadata keys"><input className="input mono" value={csv(c.requiredKeys)} onChange={(e) => set({ requiredKeys: toList(e.target.value) })} /></Field>
          <Field label="Allowed MIME types"><input className="input mono" value={csv(c.allowedMimeTypes)} onChange={(e) => set({ allowedMimeTypes: toList(e.target.value).length ? toList(e.target.value) : undefined })} /></Field>
          <Field label="Max size (bytes)"><input className="input mono" type="number" min={0} value={num(c.maxSizeBytes)} onChange={(e) => set({ maxSizeBytes: e.target.value === '' ? undefined : Math.max(0, Math.floor(Number(e.target.value))) })} /></Field>
        </div>
      )
  }
}
