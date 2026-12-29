import { useEffect, useState } from 'react'
import { Download, FileJson, FileUp, Search, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { verifyEvidence, type VerificationReport } from '@/engine/evidence'
import { usePending } from '@/nav'
import { actions, getState, useStore, type StoredEvidence } from '@/store/store'
import { useConfirm } from '@/ui/confirm'
import { Dot, EmptyState, Notice, PageHeader, SampleBadge, download, fmtRel, safeJson } from '@/ui/primitives'
import BundleDetail from './BundleDetail'

type Reports = Record<string, { bundle: unknown; report: VerificationReport }>

export default function EvidenceExplorer() {
  const confirm = useConfirm()
  const list = useStore((s) => s.evidence)
  const [sel, setSel] = useState<string | undefined>(list[0]?.id)
  const [reports, setReports] = useState<Reports>({})
  const [paste, setPaste] = useState('')
  const [showImport, setShowImport] = useState(false)
  const [q, setQ] = useState('')
  const [origin, setOrigin] = useState('all')
  const [integrity, setIntegrity] = useState('all')
  const [signed, setSigned] = useState('all')
  usePending('evidence', setSel)

  // Re-verify every stored bundle whenever the list changes, so the filters and the summary are always computed, never remembered.
  useEffect(() => {
    let live = true
    void Promise.all(list.map(async (e) => [e.id, { bundle: e.bundle, report: await verifyEvidence(e.bundle) }] as const)).then((rs) => live && setReports(Object.fromEntries(rs)))
    return () => { live = false }
  }, [list])

  const reportOf = (e: StoredEvidence) => (reports[e.id]?.bundle === e.bundle ? reports[e.id].report : null)
  const current = list.find((e) => e.id === sel) ?? list[0]

  const verified = list.filter((e) => reportOf(e)?.integrityOk).length
  const failed = list.filter((e) => { const r = reportOf(e); return r && !r.ok }).length
  const signedCount = list.filter((e) => reportOf(e)?.signature.valid).length

  const shown = list.filter((e) => {
    const r = reportOf(e)
    if (q.trim() && !e.label.toLowerCase().includes(q.trim().toLowerCase())) return false
    if (origin !== 'all' && e.origin !== origin) return false
    if (integrity === 'verified' && !r?.ok) return false
    if (integrity === 'failed' && !(r && !r.ok)) return false
    if (signed === 'signed' && !r?.signature.present) return false
    if (signed === 'unsigned' && r?.signature.present) return false
    return true
  })

  const doImport = async (text: string) => {
    const parsed = safeJson(text)
    if (!parsed.ok) return toast.error('Not valid JSON', { description: parsed.error })
    const v = await verifyEvidence(parsed.value)
    if (!v.schemaOk) return toast.error('Not a valid evidence bundle', { description: v.schemaIssues[0] })
    const rec = actions.addEvidence(`Imported ${v.bundle!.runId}`, parsed.value, 'import')
    setSel(rec.id)
    setShowImport(false)
    setPaste('')
    toast[v.integrityOk ? 'success' : 'warning'](v.integrityOk ? 'Imported. Integrity hash verified.' : 'Imported, but the integrity hash does not match the content.')
  }

  const remove = async (e: StoredEvidence) => {
    if (await confirm({ title: 'Delete this evidence bundle?', body: `"${e.label}" is removed from this browser. A file you exported earlier is not affected.`, confirmLabel: 'Delete bundle', destructive: true })) {
      actions.deleteEvidence(e.id)
      toast.success('Bundle deleted')
    }
  }

  return (
    <div>
      <PageHeader
        title="Evidence Vault"
        subtitle="Structured evidence bundles for every evaluation run. Export them, re-import them, and recompute their integrity hash at any time."
        actions={
          <>
            <button className="btn" disabled={list.length === 0} onClick={() => download(`arcpilot-evidence-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(getState().evidence.map((e) => e.bundle), null, 2))}><Download size={15} /> Export all</button>
            <button className="btn btn-primary" onClick={() => setShowImport((s) => !s)} aria-expanded={showImport}><FileUp size={15} /> Import bundle</button>
          </>
        }
      />

      {showImport && (
        <div className="card p-4 mb-4 grid gap-3">
          <div className="eyebrow">Import a bundle</div>
          <input type="file" accept="application/json,.json" className="text-sm" aria-label="Evidence bundle file" onChange={(e) => e.target.files?.[0] && void e.target.files[0].text().then(setPaste)} />
          <textarea className="input mono text-xs" rows={6} placeholder="…or paste an evidence bundle JSON" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <div className="flex gap-2"><button className="btn btn-primary" disabled={!paste.trim()} onClick={() => void doImport(paste)}>Validate and import</button><button className="btn btn-ghost" onClick={() => setShowImport(false)}>Close</button></div>
        </div>
      )}

      {list.length === 0 ? (
        <EmptyState icon={FileJson} title="No evidence bundles yet" body="Run a scenario in the Scenario Lab and choose “Generate evidence bundle”, or import a bundle file. Bundles you generate from sample scenarios are labelled as sample data." />
      ) : (
        <>
          <section className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-5" aria-label="Vault summary">
            <div className="card p-3.5"><div className="eyebrow">Bundles</div><div className="display text-xl font-semibold mt-1 tabular-nums">{list.length}</div></div>
            <div className="card p-3.5"><div className="eyebrow">Integrity verified</div><div className={`display text-xl font-semibold mt-1 tabular-nums ${failed ? 'text-danger' : 'text-success'}`}>{verified}/{list.length}</div></div>
            <div className="card p-3.5"><div className="eyebrow">Valid signatures</div><div className="display text-xl font-semibold mt-1 tabular-nums">{signedCount}</div></div>
            <div className="card p-3.5"><div className="eyebrow">Failed checks</div><div className={`display text-xl font-semibold mt-1 tabular-nums ${failed ? 'text-danger' : ''}`}>{failed}</div></div>
          </section>

          <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
            <aside className="grid gap-3 content-start" aria-label="Bundles">
              <div className="relative"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" /><input className="input !pl-8" placeholder="Search bundles" aria-label="Search bundles" value={q} onChange={(e) => setQ(e.target.value)} /></div>
              <div className="grid grid-cols-3 gap-2">
                <select className="input !px-2" aria-label="Filter by origin" value={origin} onChange={(e) => setOrigin(e.target.value)}><option value="all">Any origin</option><option value="sample">Sample</option><option value="import">Imported</option><option value="onchain">On-chain</option></select>
                <select className="input !px-2" aria-label="Filter by integrity" value={integrity} onChange={(e) => setIntegrity(e.target.value)}><option value="all">Any integrity</option><option value="verified">Verified</option><option value="failed">Failed</option></select>
                <select className="input !px-2" aria-label="Filter by signature" value={signed} onChange={(e) => setSigned(e.target.value)}><option value="all">Any signature</option><option value="signed">Signed</option><option value="unsigned">Unsigned</option></select>
              </div>
              <ul className="grid gap-1.5 max-h-[640px] overflow-auto">
                {shown.map((e) => {
                  const r = reportOf(e)
                  return (
                    <li key={e.id}>
                      <button onClick={() => setSel(e.id)} aria-pressed={e.id === current?.id} className={`card p-3 text-left w-full ${e.id === current?.id ? '!border-[var(--accent)] bg-surface-strong' : 'hover:bg-surface-strong'}`}>
                        <div className="text-[13.5px] font-medium break-words">{e.label}</div>
                        <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-subtle">
                          {e.origin === 'sample' ? <SampleBadge label="SAMPLE" /> : <span className="badge">{e.origin.toUpperCase()}</span>}
                          <span className="inline-flex items-center gap-1.5"><Dot tone={!r ? 'idle' : r.ok ? 'success' : 'danger'} />{!r ? 'checking' : r.ok ? 'verified' : 'failed'}</span>
                          {r?.signature.present && <span className="inline-flex items-center gap-1"><ShieldCheck size={12} />{r.signature.valid ? 'signed' : 'bad signature'}</span>}
                          <span>{fmtRel(e.savedAt)}</span>
                        </div>
                      </button>
                    </li>
                  )
                })}
                {shown.length === 0 && <li className="text-sm text-muted px-1 py-4 text-center">No bundle matches these filters.</li>}
              </ul>
            </aside>
            {current && <BundleDetail key={current.id} current={current} ver={reportOf(current)} onDelete={() => void remove(current)} />}
          </div>
        </>
      )}

      <div className="mt-6">
        <Notice title="Integrity is not authenticity, and neither is truth">
          A matching hash proves the bundle's bytes were not changed after it was generated. An optional wallet signature shows that someone holding that key signed it, not who they are. Neither shows that the deliverable is correct or that the evaluator is trustworthy.
        </Notice>
      </div>
    </div>
  )
}
