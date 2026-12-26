import { useState, type ReactNode } from 'react'
import { AlertTriangle, Check, Copy, Info, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'

export function download(filename: string, content: string, mime = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <path d="M8 23 16 7l8 16h-5l-3-6-3 6z" fill="var(--accent-ink)" />
    </svg>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div className="min-w-0">
        <h1 className="display text-3xl font-semibold text-balance">{title}</h1>
        {subtitle && <p className="text-muted mt-1.5 max-w-[65ch] text-pretty">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Notice({ tone = 'info', title, children }: { tone?: 'info' | 'warn'; title?: string; children: ReactNode }) {
  const Icon = tone === 'warn' ? AlertTriangle : Info
  return (
    <div className="card-inner flex gap-3 p-3.5 text-sm" role={tone === 'warn' ? 'alert' : 'note'}>
      <Icon size={18} className={tone === 'warn' ? 'text-warn shrink-0 mt-0.5' : 'text-accent shrink-0 mt-0.5'} />
      <div className="text-muted text-pretty">
        {title && <div className="font-semibold text-ink mb-0.5">{title}</div>}
        {children}
      </div>
    </div>
  )
}

export function SampleBadge({ label = 'SAMPLE DATA' }: { label?: string }) {
  return (
    <span className="badge badge-sample" title="Generated locally by ArcPilot. Nothing here was read from a blockchain.">
      {label}
    </span>
  )
}

export function StatusBadge({ status }: { status: 'PASS' | 'FAIL' | 'pass' | 'fail' | 'error' }) {
  const s = status.toUpperCase()
  return <span className={`badge ${s === 'PASS' ? 'badge-pass' : s === 'FAIL' ? 'badge-fail' : 'badge-warn'}`}>{s}</span>
}

export function EmptyState({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center text-center gap-3 py-12 px-6">
      <Icon size={28} className="text-subtle" />
      <div className="font-semibold">{title}</div>
      <p className="text-muted text-sm max-w-[48ch] text-pretty">{body}</p>
      {action}
    </div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-ink-2">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint && <span className="block text-xs text-subtle mt-1">{hint}</span>}
    </label>
  )
}

export function CopyValue({ value, short = true, label }: { value: string; short?: boolean; label?: string }) {
  const [done, setDone] = useState(false)
  const shown = short && value.length > 22 ? `${value.slice(0, 10)}…${value.slice(-8)}` : value
  return (
    <button
      type="button"
      className="mono inline-flex items-center gap-1.5 text-xs text-ink-2 hover:text-ink break-all text-left"
      title={`${label ?? 'Copy'}: ${value}`}
      onClick={() => {
        navigator.clipboard
          .writeText(value)
          .then(() => {
            setDone(true)
            setTimeout(() => setDone(false), 1200)
          })
          .catch(() => toast.error('Clipboard unavailable'))
      }}
    >
      <span>{shown}</span>
      {done ? <Check size={12} className="text-success shrink-0" /> : <Copy size={12} className="text-subtle shrink-0" />}
    </button>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: T; label: string }>; value: T; onChange: (t: T) => void }) {
  return (
    <div role="tablist" className="flex flex-wrap gap-1">
      {tabs.map((t) => (
        <button key={t.id} role="tab" type="button" className="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

export function Code({ children, maxH = 'max-h-80' }: { children: ReactNode; maxH?: string }) {
  return <pre className={`mono text-xs leading-relaxed p-3 card-inner overflow-auto whitespace-pre-wrap break-words ${maxH}`}>{children}</pre>
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: 'success' | 'danger' }) {
  return (
    <div className="card p-4">
      <div className="eyebrow">{label}</div>
      <div className={`display text-3xl font-semibold mt-1 tabular-nums ${tone === 'success' ? 'text-success' : tone === 'danger' ? 'text-danger' : ''}`}>{value}</div>
    </div>
  )
}

export const fmtTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })
export const fmtUnix = (s: number) => new Date(s * 1000).toISOString().replace('.000Z', 'Z')

export function readFileText(file: File): Promise<string> {
  return file.text()
}

/** Largest text ArcPilot will parse from an import or paste. Bigger inputs are refused before JSON.parse runs. */
export const MAX_IMPORT_CHARS = 2_000_000

export function safeJson(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  if (text.length > MAX_IMPORT_CHARS) return { ok: false, error: `Input is larger than ${MAX_IMPORT_CHARS.toLocaleString()} characters` }
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Invalid JSON' }
  }
}
