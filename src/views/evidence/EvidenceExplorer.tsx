import { useEffect, useState, type ReactNode } from 'react'
import { Download, FileJson, FileUp, GitCompare, ShieldCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { compareEvidence, evidenceReport, verifyEvidence, type VerificationReport } from '@/engine/evidence'
import { sha256Hex } from '@/engine/hash'
import type { EvidenceBundle } from '@/engine/types'
import { actions, useStore, type StoredEvidence } from '@/store/store'
import { Code, CopyValue, EmptyState, Field, Notice, PageHeader, SampleBadge, StatusBadge, download, fmtTime, safeJson } from '@/ui/primitives'
import RuleResults from '@/ui/RuleResults'
import SignatureAndBinding from './SignatureAndBinding'

export default function EvidenceExplorer() {
  const list = useStore((s) => s.evidence)
  const [sel, setSel] = useState<string | undefined>(list[0]?.id)
  const [cmp, setCmp] = useState<string>('')
  const [verState, setVerState] = useState<{ id: string; bundle: unknown; report: VerificationReport } | null>(null)
  const [paste, setPaste] = useState('')
  const [showImport, setShowImport] = useState(false)
  const [probe, setProbe] = useState('')
  const [probeState, setProbeState] = useState<{ text: string; hash: string } | null>(null)
  const current = list.find((e) => e.id === sel) ?? list[0]
  const other = list.find((e) => e.id === cmp)

  useEffect(() => {
    let live = true
    if (current) void verifyEvidence(current.bundle).then((report) => live && setVerState({ id: current.id, bundle: current.bundle, report }))
    return () => {
      live = false
    }
  }, [current])

  useEffect(() => {
    let live = true
    if (probe) void sha256Hex(probe).then((hash) => live && setProbeState({ text: probe, hash }))
    return () => {
      live = false
    }
  }, [probe])

  const ver = current && verState?.id === current.id && verState.bundle === current.bundle ? verState.report : null
  const probeHash = probe && probeState?.text === probe ? probeState.hash : null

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

  const bundle = ver?.bundle
  const diffs = bundle && other ? (() => { const b = other.bundle as EvidenceBundle; return compareEvidence(bundle, b) })() : []

  return (
    <div>
      <PageHeader
        title="Evidence Explorer"
        subtitle="Structured evidence bundles for every evaluation run. Export them, re-import them, and recompute their integrity hash at any time."
        actions={<button className="btn btn-primary" onClick={() => setShowImport((s) => !s)}><FileUp size={16} /> Import bundle</button>}
      />

      {showImport && (
        <div className="card p-4 mb-4 grid gap-3">
          <input type="file" accept="application/json,.json" className="text-sm" onChange={(e) => e.target.files?.[0] && void e.target.files[0].text().then(setPaste)} />
          <textarea className="input mono text-xs" rows={6} placeholder="…or paste an evidence bundle JSON" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <div><button className="btn btn-primary" disabled={!paste.trim()} onClick={() => void doImport(paste)}>Validate and import</button></div>
        </div>
      )}

      {list.length === 0 ? (
        <EmptyState icon={FileJson} title="No evidence bundles yet" body="Run a test in the Simulation Lab and choose “Generate evidence bundle”, or import a bundle file. Bundles you generate from sample scenarios are labelled as sample data." />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
          <div className="grid gap-2 content-start">
            {list.map((e: StoredEvidence) => (
              <button key={e.id} onClick={() => setSel(e.id)} aria-pressed={e.id === current?.id} className={`card p-3 text-left ${e.id === current?.id ? '!border-[var(--border-strong)] bg-surface-strong' : 'hover:bg-surface-strong'}`}>
                <div className="text-sm font-medium break-words">{e.label}</div>
                <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-subtle">
                  {e.origin === 'sample' ? <SampleBadge label="SAMPLE" /> : <span className="badge">{e.origin.toUpperCase()}</span>}
                  <span>{fmtTime(e.savedAt)}</span>
                </div>
              </button>
            ))}
          </div>

          {current && (
            <div className="grid gap-4 content-start min-w-0">
              <div className="card p-5 grid gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="display text-xl font-semibold break-words">{current.label}</h2>
                  <div className="flex flex-wrap gap-2">
                    <button className="btn btn-sm" onClick={() => download(`evidence-${(bundle?.runId ?? current.id)}.json`, JSON.stringify(current.bundle, null, 2))}><Download size={14} /> JSON</button>
                    <button className="btn btn-sm" disabled={!bundle} onClick={() => bundle && download(`evidence-${bundle.runId}.md`, evidenceReport(bundle, ver ?? undefined), 'text/markdown')}><Download size={14} /> Report</button>
                    <button className="btn btn-sm" aria-label="Delete bundle" onClick={() => actions.deleteEvidence(current.id)}><Trash2 size={14} /></button>
                  </div>
                </div>

                {ver && (
                  <div className="card-inner p-3 grid gap-2 text-sm">
                    <div className="flex flex-wrap items-center gap-3">
                      <ShieldCheck size={18} className={ver.ok ? 'text-success' : 'text-danger'} />
                      <b>{!ver.schemaOk ? 'Schema invalid' : ver.integrityOk ? 'Integrity verified' : 'Integrity check FAILED'}</b>
                      <StatusBadge status={ver.ok ? 'PASS' : 'FAIL'} />
                    </div>
                    {ver.schemaIssues.map((i) => <div key={i} className="text-danger">{i}</div>)}
                    {ver.schemaOk && <div className="text-muted flex flex-wrap gap-x-4 gap-y-1">Recomputed <CopyValue value={ver.actualHash ?? ''} /> stored <CopyValue value={ver.expectedHash ?? ''} /></div>}
                    {ver.consistencyIssues.map((i) => <div key={i} className="text-warn">{i}</div>)}
                  </div>
                )}

                {bundle && (
                  <>
                    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 text-sm">
                      {([
                        ['Result', <b key="r">{bundle.result}</b>],
                        ['Verdict reason', bundle.verdictReason],
                        ['Job', `${bundle.jobId}${bundle.chainId ? ` · chain ${bundle.chainId}` : ''}`],
                        ['Contract', bundle.contractAddress ?? 'not tied to a contract'],
                        ['Evaluator', `${bundle.evaluatorId} · config v${bundle.evaluatorConfigVersion}`],
                        ['Generated', fmtTime(bundle.timestamp)],
                        ['Schema', `${bundle.schemaVersion} · ArcPilot ${bundle.arcpilotVersion}`],
                        ['Run', bundle.runId],
                      ] as Array<[string, ReactNode]>).map(([k, v]) => <div key={k}><dt className="eyebrow">{k}</dt><dd className="mt-0.5 break-words">{v}</dd></div>)}
                      <div><dt className="eyebrow">Deliverable SHA-256</dt><dd className="mt-0.5"><CopyValue value={bundle.deliverableHash} /></dd></div>
                      <div><dt className="eyebrow">Config hash</dt><dd className="mt-0.5"><CopyValue value={bundle.configHash} /></dd></div>
                      <div><dt className="eyebrow">Integrity hash</dt><dd className="mt-0.5"><CopyValue value={bundle.integrity.hash} /></dd></div>
                      <div><dt className="eyebrow">Suggested bytes32 reason</dt><dd className="mt-0.5"><CopyValue value={bundle.suggestedReason} /></dd></div>
                    </dl>
                    <RuleResults checks={bundle.checks} />
                  </>
                )}
              </div>

              {bundle && <SignatureAndBinding id={current.id} bundle={bundle} ver={ver} />}

              {bundle && (
                <div className="card p-4 grid gap-3">
                  <div className="eyebrow">Check a deliverable against this bundle</div>
                  <Field label="Paste the deliverable exactly as submitted" hint="Whitespace and line endings change the hash.">
                    <textarea className="input mono text-xs" rows={4} spellCheck={false} value={probe} onChange={(e) => setProbe(e.target.value)} />
                  </Field>
                  {probeHash && <div className="flex flex-wrap items-center gap-3 text-sm"><StatusBadge status={probeHash === bundle.deliverableHash ? 'PASS' : 'FAIL'} /> {probeHash === bundle.deliverableHash ? 'These bytes match the deliverable hash recorded in the bundle.' : 'These bytes do NOT match the recorded deliverable hash.'}</div>}
                </div>
              )}

              {bundle && list.length > 1 && (
                <div className="card p-4 grid gap-3">
                  <div className="flex flex-wrap items-center gap-3"><GitCompare size={16} /><span className="eyebrow">Compare with another bundle</span>
                    <select className="input !w-auto max-w-full min-w-0" aria-label="Bundle to compare" value={cmp} onChange={(e) => setCmp(e.target.value)}>
                      <option value="">Select…</option>
                      {list.filter((e) => e.id !== current.id).map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
                    </select>
                  </div>
                  {other && (diffs.length === 0 ? <p className="text-sm text-muted">No differences in the compared fields.</p> : (
                    <table className="tbl"><thead><tr><th>Field</th><th>This bundle</th><th>Other bundle</th></tr></thead>
                      <tbody>{diffs.map((d) => <tr key={d.field}><td className="mono text-xs">{d.field}</td><td className="mono text-xs break-all">{String(d.a)}</td><td className="mono text-xs break-all">{String(d.b)}</td></tr>)}</tbody></table>
                  ))}
                </div>
              )}

              {bundle && (
                <div className="grid gap-2">
                  <div className="eyebrow">Human-readable report</div>
                  <Code maxH="max-h-96">{evidenceReport(bundle, ver ?? undefined)}</Code>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="mt-6">
        <Notice title="Integrity is not authenticity, and neither is truth">
          A matching hash proves the bundle's bytes were not changed after it was generated. It does not show who produced it (bundles are not signed) and it does not show that the deliverable is correct or that the evaluator is trustworthy.
        </Notice>
      </div>
    </div>
  )
}
