import { useMemo, useState } from 'react'
import { ArrowRight, BookOpen, Download, FileSearch, FlaskConical, History, Moon, PanelLeft, PencilRuler, Plus, Search, Sun, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { BUILTIN_SCENARIOS } from '@/engine/scenarios'
import { NAV_SECTIONS, VIEW_META, setPending, type View } from '@/nav'
import { actions, getState, useStore } from '@/store/store'
import { DOC_TOPICS } from '@/views/docs/topics'
import { download } from '@/ui/primitives'

interface Item {
  id: string
  group: string
  label: string
  hint?: string
  icon: LucideIcon
  run: () => void
}

/** Ctrl/Cmd + K: jump to a page, an evaluator, a scenario, a bundle, a run, a documentation topic, or run a workspace command. */
export default function CommandPalette({ open, onClose, go }: { open: boolean; onClose: () => void; go: (v: View) => void }) {
  // Mounting the body only while open gives every opening a fresh query and selection without any reset effect.
  return open ? <PaletteBody onClose={onClose} go={go} /> : null
}

function PaletteBody({ onClose, go }: { onClose: () => void; go: (v: View) => void }) {
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const configs = useStore((s) => s.configs)
  const tests = useStore((s) => s.customTests)
  const evidence = useStore((s) => s.evidence)
  const runs = useStore((s) => s.runs)
  const theme = useStore((s) => s.theme)
  const collapsed = useStore((s) => s.settings.sidebarCollapsed)

  const items = useMemo<Item[]>(() => {
    const out: Item[] = []
    for (const section of NAV_SECTIONS) {
      for (const id of section.items) {
        const m = VIEW_META[id]
        out.push({ id: `view-${id}`, group: 'Pages', label: m.label, hint: m.hint, icon: m.icon, run: () => go(id) })
      }
    }
    out.push(
      { id: 'cmd-new-eval', group: 'Commands', label: 'Create a new evaluator', hint: 'Opens the Evaluator Studio', icon: Plus, run: () => { setPending('studio', 'new'); go('studio') } },
      { id: 'cmd-theme', group: 'Commands', label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', icon: theme === 'dark' ? Sun : Moon, run: () => actions.setTheme(theme === 'dark' ? 'light' : 'dark') },
      { id: 'cmd-sidebar', group: 'Commands', label: collapsed ? 'Expand the sidebar' : 'Collapse the sidebar', icon: PanelLeft, run: () => actions.setSettings({ sidebarCollapsed: !collapsed }) },
      {
        id: 'cmd-backup', group: 'Commands', label: 'Download a workspace backup', hint: 'Evaluators, runs, evidence and settings as JSON', icon: Download,
        run: () => { download(`arcpilot-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(getState(), null, 2)); toast.success('Backup downloaded') },
      },
    )
    for (const c of configs) out.push({ id: `cfg-${c.id}`, group: 'Evaluators', label: c.name, hint: `v${c.version} · ${c.rules.length} rules`, icon: PencilRuler, run: () => { actions.setActiveConfig(c.id); go('studio') } })
    for (const t of [...BUILTIN_SCENARIOS, ...tests]) out.push({ id: `sc-${t.id}`, group: 'Scenarios', label: t.name, hint: t.builtin ? 'Built-in' : 'Custom', icon: FlaskConical, run: () => { setPending('lab', t.id); go('lab') } })
    for (const e of evidence.slice(0, 20)) out.push({ id: `ev-${e.id}`, group: 'Evidence', label: e.label, hint: e.origin, icon: FileSearch, run: () => { setPending('evidence', e.id); go('evidence') } })
    for (const r of runs.slice(0, 10)) out.push({ id: `run-${r.id}`, group: 'Runs', label: `${r.suite} · ${new Date(r.startedAt).toLocaleString()}`, hint: r.configName, icon: History, run: () => { setPending('reports', r.id); go('reports') } })
    for (const d of DOC_TOPICS) out.push({ id: `doc-${d.id}`, group: 'Documentation', label: d.title, hint: d.summary, icon: BookOpen, run: () => { setPending('docs', d.id); go('docs') } })
    return out
  }, [configs, tests, evidence, runs, theme, collapsed, go])

  const results = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) return items.filter((i) => i.group === 'Pages' || i.group === 'Commands')
    return items.filter((i) => `${i.label} ${i.hint ?? ''} ${i.group}`.toLowerCase().includes(needle)).slice(0, 40)
  }, [items, q])

  const choose = (i: Item | undefined) => {
    if (!i) return
    onClose()
    i.run()
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, results.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); choose(results[idx]) }
    else if (e.key === 'Escape') { e.preventDefault(); onClose() }
  }

  let lastGroup = ''
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog !max-w-[600px] overflow-hidden" role="dialog" aria-modal="true" aria-label="Command palette" onKeyDown={onKey}>
        <div className="flex items-center gap-2.5 px-4 border-b border-line">
          <Search size={16} className="text-subtle shrink-0" />
          <input
            autoFocus
            value={q}
            onChange={(e) => { setQ(e.target.value); setIdx(0) }}
            placeholder="Search pages, evaluators, scenarios, evidence, docs…"
            aria-label="Search"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={results[idx] ? `pal-${results[idx].id}` : undefined}
            className="h-12 w-full bg-transparent outline-none text-[14px] placeholder:text-subtle"
          />
          <span className="kbd">Esc</span>
        </div>
        <div id="palette-list" role="listbox" className="max-h-[52vh] overflow-auto p-2">
          {results.length === 0 && <div className="px-3 py-8 text-center text-sm text-muted">Nothing matches “{q}”.</div>}
          {results.map((i, n) => {
            const header = i.group !== lastGroup
            lastGroup = i.group
            return (
              <div key={i.id}>
                {header && <div className="eyebrow px-3 pt-2.5 pb-1">{i.group}</div>}
                <button
                  id={`pal-${i.id}`}
                  role="option"
                  aria-selected={n === idx}
                  type="button"
                  data-active={n === idx}
                  className="menu-item !min-h-[40px]"
                  onMouseEnter={() => setIdx(n)}
                  onClick={() => choose(i)}
                >
                  <i.icon size={16} className="text-subtle shrink-0" />
                  <span className="truncate">{i.label}</span>
                  {i.hint && <span className="text-xs text-subtle truncate ml-auto max-w-[45%]">{i.hint}</span>}
                  {n === idx && <ArrowRight size={14} className="text-subtle shrink-0" />}
                </button>
              </div>
            )
          })}
        </div>
        <div className="flex items-center gap-3 px-4 py-2 border-t border-line text-xs text-subtle">
          <span><span className="kbd">↑</span> <span className="kbd">↓</span> move</span>
          <span><span className="kbd">Enter</span> open</span>
          <span className="ml-auto">Read-only: nothing here sends a transaction</span>
        </div>
      </div>
    </div>
  )
}
