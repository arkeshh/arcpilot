import { useMemo, useRef, useState } from 'react'
import { ChevronDown, Copy, Download, FileUp, LayoutTemplate, Plus, Save, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { canonicalize, newId } from '@/engine/hash'
import { validateEvaluatorConfig } from '@/engine/schemas'
import { TEMPLATES, blankConfig } from '@/engine/templates'
import type { EvaluatorConfig } from '@/engine/types'
import { usePending } from '@/nav'
import { actions, SAMPLE_CONFIG_ID, useStore } from '@/store/store'
import { useConfirm } from '@/ui/confirm'
import { Menu } from '@/ui/Menu'
import { Notice, PageHeader, SampleBadge, Tabs, download, safeJson } from '@/ui/primitives'
import JsonTab from './JsonTab'
import CompareTab from './CompareTab'
import CoverageTab from './CoverageTab'
import PreviewTab from './PreviewTab'
import RegistryTab from './RegistryTab'
import RulesTab from './RulesTab'
import SummaryPanel from './SummaryPanel'
import VersionsTab from './VersionsTab'

type Tab = 'builder' | 'json' | 'test' | 'coverage' | 'compare' | 'registry' | 'versions'

/** Bump a rule's version when its label or config differs from the saved copy. */
function bumpRuleVersions(saved: EvaluatorConfig | undefined, draft: EvaluatorConfig): EvaluatorConfig {
  if (!saved) return draft
  return {
    ...draft,
    rules: draft.rules.map((r) => {
      const prev = saved.rules.find((x) => x.id === r.id)
      if (!prev) return r
      const changed = canonicalize({ c: prev.config, l: prev.label, t: prev.type }) !== canonicalize({ c: r.config, l: r.label, t: r.type })
      return changed ? { ...r, version: prev.version + 1 } : { ...r, version: prev.version }
    }),
  }
}

/** Remounts the editor whenever the saved configuration changes, so the draft always starts from the saved copy. */
export default function EvaluatorStudio() {
  const configs = useStore((s) => s.configs)
  const activeId = useStore((s) => s.activeConfigId)
  const [startImport, setStartImport] = useState(false)
  usePending('studio', (what) => {
    if (what === 'new') void actions.saveConfig(blankConfig()).then((c) => toast.success(`Created ${c.name}`))
    if (what === 'import') setStartImport(true)
  })
  const saved = configs.find((c) => c.id === activeId) ?? configs[0]
  return <StudioEditor key={`${saved.id}:${saved.version}`} saved={saved} configs={configs} startImport={startImport} />
}

function StudioEditor({ saved, configs, startImport }: { saved: EvaluatorConfig; configs: EvaluatorConfig[]; startImport: boolean }) {
  const confirm = useConfirm()
  const [draft, setDraft] = useState<EvaluatorConfig>(saved)
  const [tab, setTab] = useState<Tab>('builder')
  const [importText, setImportText] = useState('')
  const [showImport, setShowImport] = useState(startImport)
  const [filter, setFilter] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const dirty = useMemo(() => canonicalize({ r: draft.rules, n: draft.name, d: draft.description }) !== canonicalize({ r: saved.rules, n: saved.name, d: saved.description }), [draft, saved])
  const validation = validateEvaluatorConfig(draft)
  const issuesByRule = useMemo(() => {
    const out: Record<number, string[]> = {}
    for (const i of validation.issues) {
      const m = /^rules\.(\d+)/.exec(i.path)
      if (m) (out[Number(m[1])] ??= []).push(`${i.path.replace(/^rules\.\d+\.?/, '') || 'rule'}: ${i.message}`)
    }
    return out
  }, [validation.issues])

  const save = async () => {
    if (!validation.ok) {
      toast.error(`Fix ${validation.issues.length} configuration issue(s) before saving`, { description: validation.issues[0].message })
      return
    }
    const s = await actions.saveConfig(bumpRuleVersions(saved, draft))
    toast.success(`Saved ${s.name} as v${s.version}`)
  }

  const selectConfig = async (id: string) => {
    if (id === saved.id) return
    if (dirty && !(await confirm({ title: 'Discard unsaved changes?', body: `"${saved.name}" has changes that are not saved. Switching evaluators discards them.`, confirmLabel: 'Discard and switch', destructive: true }))) return
    actions.setActiveConfig(id)
  }

  const importConfig = async (text: string) => {
    const parsed = safeJson(text)
    if (!parsed.ok) return toast.error('Not valid JSON', { description: parsed.error })
    const v = validateEvaluatorConfig(parsed.value)
    if (!v.ok || !v.config) return toast.error('Not a valid evaluator configuration', { description: v.issues[0]?.message })
    const now = new Date().toISOString()
    const exists = configs.some((c) => c.id === v.config!.id)
    const s = await actions.saveConfig({ ...v.config, id: exists ? newId('cfg') : v.config.id, version: 1, createdAt: now, updatedAt: now })
    toast.success(`Imported ${s.name}`)
    setShowImport(false)
    setImportText('')
  }

  const fromTemplate = async (id: string) => {
    const t = TEMPLATES.find((x) => x.id === id)
    if (t) toast.success(`Created ${(await actions.saveConfig(t.build())).name}`)
  }

  const remove = async () => {
    if (await confirm({ title: `Delete "${saved.name}"?`, body: 'The evaluator and its whole version history are removed from this browser. Past runs and evidence that mention it are kept.', confirmLabel: 'Delete evaluator', destructive: true })) {
      actions.deleteConfig(saved.id)
      toast.success('Evaluator deleted')
    }
  }

  const shown = configs.filter((c) => c.name.toLowerCase().includes(filter.trim().toLowerCase()))

  return (
    <div>
      <PageHeader
        title="Evaluator Studio"
        subtitle="Build evaluator configurations from deterministic, declarative rules. Version them, compare them and test them."
        actions={
          <>
            <button className="btn" onClick={() => download(`${draft.name.replace(/\W+/g, '-').toLowerCase()}.evaluator.json`, JSON.stringify(draft, null, 2))}><Download size={15} /> Export</button>
            <button className="btn" onClick={() => setShowImport((s) => !s)} aria-expanded={showImport}><FileUp size={15} /> Import</button>
            {dirty && <button className="btn btn-ghost" onClick={() => setDraft(saved)}><Undo2 size={15} /> Discard</button>}
            <button className="btn btn-primary" disabled={!dirty} onClick={() => void save()}><Save size={15} /> {dirty ? 'Save changes' : 'Saved'}</button>
          </>
        }
      />

      {showImport && (
        <div className="card p-4 mb-4 grid gap-3">
          <div className="eyebrow">Import configuration</div>
          <input ref={fileRef} type="file" accept="application/json,.json" className="text-sm" aria-label="Evaluator JSON file" onChange={(e) => e.target.files?.[0] && void e.target.files[0].text().then((t) => setImportText(t))} />
          <textarea className="input mono text-xs" rows={6} placeholder="…or paste evaluator JSON here" value={importText} onChange={(e) => setImportText(e.target.value)} />
          <div className="flex gap-2"><button className="btn btn-primary" disabled={!importText.trim()} onClick={() => void importConfig(importText)}>Validate and import</button><button className="btn btn-ghost" onClick={() => setShowImport(false)}>Close</button></div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[224px_minmax(0,1fr)]">
        <aside className="grid gap-3 content-start" aria-label="Evaluators">
          <div className="flex items-center justify-between"><div className="eyebrow">Configurations</div><span className="text-xs text-subtle tabular-nums">{configs.length}</span></div>
          {configs.length > 5 && <input className="input" placeholder="Filter evaluators" aria-label="Filter evaluators" value={filter} onChange={(e) => setFilter(e.target.value)} />}
          <div className="grid gap-1.5">
            {shown.map((c) => (
              <button key={c.id} onClick={() => void selectConfig(c.id)} aria-pressed={c.id === saved.id} className={`card p-3 text-left transition-colors ${c.id === saved.id ? '!border-[var(--accent)] bg-surface-strong' : 'hover:bg-surface-strong'}`}>
                <div className="font-medium text-[13.5px] truncate">{c.name}</div>
                <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-subtle">
                  <span className="mono">v{c.version}</span>
                  <span>{c.rules.length} rules</span>
                  {c.id === SAMPLE_CONFIG_ID && <SampleBadge label="SAMPLE" />}
                </div>
              </button>
            ))}
            {shown.length === 0 && <p className="text-sm text-muted px-1">No evaluator matches "{filter}".</p>}
          </div>
          <div className="flex gap-1.5">
            <button className="btn btn-sm flex-1" onClick={() => void actions.saveConfig(blankConfig())}><Plus size={14} /> New</button>
            <button className="btn btn-sm flex-1" onClick={() => void actions.duplicateConfig(saved.id).then(() => toast.success('Duplicated'))}><Copy size={14} /> Duplicate</button>
            <button className="btn btn-sm" aria-label="Delete evaluator" disabled={configs.length <= 1} onClick={() => void remove()}><Trash2 size={14} /></button>
          </div>
          <Menu
            label="Templates"
            trigger={({ open, toggle }) => (
              <button className="btn btn-sm w-full justify-between" aria-haspopup="menu" aria-expanded={open} onClick={toggle}><span className="inline-flex items-center gap-2"><LayoutTemplate size={14} />From a template</span><ChevronDown size={14} /></button>
            )}
          >
            {(close) => TEMPLATES.map((t) => (
              <button key={t.id} role="menuitem" className="menu-item !h-auto !py-2 flex-col !items-start gap-0.5" onClick={() => { close(); void fromTemplate(t.id) }}>
                <span className="font-medium">{t.name}</span>
                <span className="text-xs text-subtle text-pretty">{t.description}</span>
              </button>
            ))}
          </Menu>
        </aside>

        <div className="min-w-0 grid gap-4 content-start">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'builder', label: 'Visual builder' }, { id: 'json', label: 'JSON editor' }, { id: 'test', label: 'Test' }, { id: 'coverage', label: 'Coverage' }, { id: 'compare', label: 'Compare' }, { id: 'registry', label: 'Registry' }, { id: 'versions', label: 'Versions' }]} />
            <div className="text-xs text-subtle flex items-center gap-2">
              <span className="mono">{saved.name} · v{saved.version}</span>
              {dirty && <span className="badge badge-warn">UNSAVED CHANGES</span>}
            </div>
          </div>

          {(tab === 'builder' || tab === 'json') && (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
              <div className="min-w-0 grid gap-4 content-start">
                {tab === 'builder' ? <RulesTab draft={draft} setDraft={setDraft} issues={issuesByRule} /> : <JsonTab key={canonicalize(draft)} draft={draft} saved={saved} setDraft={setDraft} />}
                {tab === 'builder' && <Notice>Saving a change creates a new configuration version and a new configuration hash. Evidence bundles record both, so a result can always be traced to the exact rules that produced it.</Notice>}
              </div>
              <SummaryPanel draft={draft} saved={saved} dirty={dirty} />
            </div>
          )}
          {tab === 'test' && <PreviewTab draft={draft} />}
          {tab === 'coverage' && <CoverageTab draft={draft} />}
          {tab === 'compare' && <CompareTab draft={draft} saved={saved} />}
          {tab === 'registry' && <RegistryTab saved={saved} dirty={dirty} />}
          {tab === 'versions' && <VersionsTab configId={saved.id} onRestore={(c) => { setDraft({ ...c, id: saved.id, version: saved.version }); setTab('builder'); toast.info(`Loaded v${c.version} into the editor. Save to publish it as a new version.`) }} />}
        </div>
      </div>
    </div>
  )
}
