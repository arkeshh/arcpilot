import { useMemo, useRef, useState } from 'react'
import { Copy, Download, FileUp, Plus, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { canonicalize, newId } from '@/engine/hash'
import { validateEvaluatorConfig } from '@/engine/schemas'
import { TEMPLATES, blankConfig } from '@/engine/templates'
import type { EvaluatorConfig } from '@/engine/types'
import { actions, SAMPLE_CONFIG_ID, useStore } from '@/store/store'
import { Notice, PageHeader, SampleBadge, Tabs, download, safeJson } from '@/ui/primitives'
import PreviewTab from './PreviewTab'
import RulesTab from './RulesTab'
import VersionsTab from './VersionsTab'

type Tab = 'rules' | 'preview' | 'versions'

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
  const saved = configs.find((c) => c.id === activeId) ?? configs[0]
  return <StudioEditor key={`${saved.id}:${saved.version}`} saved={saved} configs={configs} />
}

function StudioEditor({ saved, configs }: { saved: EvaluatorConfig; configs: EvaluatorConfig[] }) {
  const [draft, setDraft] = useState<EvaluatorConfig>(saved)
  const [tab, setTab] = useState<Tab>('rules')
  const [importText, setImportText] = useState('')
  const [showImport, setShowImport] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const dirty = useMemo(() => canonicalize({ r: draft.rules, n: draft.name, d: draft.description }) !== canonicalize({ r: saved.rules, n: saved.name, d: saved.description }), [draft, saved])

  const save = async () => {
    const check = validateEvaluatorConfig(draft)
    if (!check.ok) {
      toast.error(`Fix ${check.issues.length} configuration issue(s) before saving`, { description: check.issues[0].message })
      return
    }
    const s = await actions.saveConfig(bumpRuleVersions(saved, draft))
    toast.success(`Saved ${s.name} as v${s.version}`)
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

  return (
    <div>
      <PageHeader
        title="Evaluator Studio"
        subtitle="Build evaluator configurations from deterministic, declarative rules. Version them, compare them and test them."
        actions={
          <>
            <button className="btn" onClick={() => download(`${draft.name.replace(/\W+/g, '-').toLowerCase()}.evaluator.json`, JSON.stringify(draft, null, 2))}><Download size={16} /> Export</button>
            <button className="btn" onClick={() => setShowImport((s) => !s)}><FileUp size={16} /> Import</button>
            <button className="btn btn-primary" disabled={!dirty} onClick={() => void save()}><Save size={16} /> {dirty ? 'Save' : 'Saved'}</button>
          </>
        }
      />

      {showImport && (
        <div className="card p-4 mb-4 grid gap-3">
          <div className="eyebrow">Import configuration</div>
          <input ref={fileRef} type="file" accept="application/json,.json" className="text-sm" onChange={(e) => e.target.files?.[0] && void e.target.files[0].text().then((t) => setImportText(t))} />
          <textarea className="input mono text-xs" rows={6} placeholder="…or paste evaluator JSON here" value={importText} onChange={(e) => setImportText(e.target.value)} />
          <div><button className="btn btn-primary" disabled={!importText.trim()} onClick={() => void importConfig(importText)}>Validate and import</button></div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <div className="grid gap-3 content-start">
          <div className="eyebrow">Evaluators</div>
          {configs.map((c) => (
            <button key={c.id} onClick={() => actions.setActiveConfig(c.id)} aria-pressed={c.id === saved.id} className={`card p-3 text-left transition-colors ${c.id === saved.id ? '!border-[var(--border-strong)] bg-surface-strong' : 'hover:bg-surface-strong'}`}>
              <div className="font-medium text-sm">{c.name}</div>
              <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-subtle">
                <span className="mono">v{c.version}</span>
                <span>{c.rules.length} rules</span>
                {c.id === SAMPLE_CONFIG_ID && <SampleBadge label="SAMPLE" />}
              </div>
            </button>
          ))}
          <div className="flex gap-2">
            <button className="btn btn-sm flex-1" onClick={() => void actions.saveConfig(blankConfig())}><Plus size={14} /> New</button>
            <button className="btn btn-sm flex-1" onClick={() => void actions.duplicateConfig(saved.id).then(() => toast.success('Duplicated'))}><Copy size={14} /> Duplicate</button>
            <button className="btn btn-sm" aria-label="Delete evaluator" disabled={configs.length <= 1} onClick={() => { if (window.confirm(`Delete "${saved.name}" and its version history?`)) actions.deleteConfig(saved.id) }}><Trash2 size={14} /></button>
          </div>
          <div className="eyebrow mt-3">From a template</div>
          {TEMPLATES.map((t) => (
            <button key={t.id} className="card p-3 text-left hover:bg-surface-strong" onClick={() => void fromTemplate(t.id)}>
              <div className="text-sm font-medium">{t.name}</div>
              <div className="text-xs text-subtle mt-0.5 text-pretty">{t.description}</div>
            </button>
          ))}
        </div>

        <div className="min-w-0 grid gap-4 content-start">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'rules', label: 'Rules' }, { id: 'preview', label: 'Preview and test' }, { id: 'versions', label: 'Versions' }]} />
            <div className="text-xs text-subtle flex items-center gap-2">
              <span className="mono">v{saved.version}</span>
              {dirty && <span className="badge badge-warn">UNSAVED CHANGES</span>}
            </div>
          </div>
          {tab === 'rules' && <RulesTab draft={draft} setDraft={setDraft} />}
          {tab === 'preview' && <PreviewTab draft={draft} />}
          {tab === 'versions' && <VersionsTab configId={saved.id} onRestore={(c) => { setDraft({ ...c, id: saved.id, version: saved.version }); setTab('rules'); toast.info(`Loaded v${c.version} into the editor. Save to publish it as a new version.`) }} />}
          {tab === 'rules' && <Notice>Saving a change creates a new configuration version and a new configuration hash. Evidence bundles record both, so a result can always be traced to the exact rules that produced it.</Notice>}
        </div>
      </div>
    </div>
  )
}
