import { useEffect, useState, type ReactNode } from 'react'
import { Download, GitCompare, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react'
import { compareEvidence, evidenceReport, type VerificationReport } from '@/engine/evidence'
import { sha256Hex } from '@/engine/hash'
import type { EvidenceBundle } from '@/engine/types'
import { useStore, type StoredEvidence } from '@/store/store'
import { Code, CopyValue, Field, Panel, StatusBadge, Tabs, download, fmtTime } from '@/ui/primitives'
import RuleResults from '@/ui/RuleResults'
import SignatureAndBinding from './SignatureAndBinding'
import FilesTab from './FilesTab'
import ShareTab from './ShareTab'
import type { BindingCheck } from '@/engine/evidence'
import type { FileCheckReport } from '@/engine/evidenceFiles'

type Tab = 'summary' | 'checks' | 'files' | 'signature' | 'compare' | 'report' | 'share'

const Row = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="grid gap-1 sm:grid-cols-[170px_1fr] sm:items-baseline py-2 border-b border-line last:border-0"><dt className="text-[13px] text-subtle">{k}</dt><dd className="text-sm min-w-0 break-words">{children}</dd></div>
)

export default function BundleDetail({ current, ver, onDelete }: { current: StoredEvidence; ver: VerificationReport | null; onDelete: () => void }) {
  const list = useStore((s) => s.evidence)
  const [tab, setTab] = useState<Tab>('summary')
  const [filesReport, setFilesReport] = useState<FileCheckReport | null>(null)
  const [binding, setBinding] = useState<BindingCheck[] | null>(null)
  const [cmp, setCmp] = useState('')
  const [probe, setProbe] = useState('')
  const [probeState, setProbeState] = useState<{ text: string; hash: string } | null>(null)
  const bundle = ver?.bundle
  const other = list.find((e) => e.id === cmp)
  const diffs = bundle && other ? compareEvidence(bundle, other.bundle as EvidenceBundle) : []

  useEffect(() => {
    let live = true
    if (probe) void sha256Hex(probe).then((hash) => live && setProbeState({ text: probe, hash }))
    return () => { live = false }
  }, [probe])
  const probeHash = probe && probeState?.text === probe ? probeState.hash : null

  const integrityLabel = !ver ? 'Checking…' : !ver.schemaOk ? 'Schema invalid' : ver.integrityOk ? 'Integrity verified' : 'Integrity check FAILED'

  return (
    <div className="grid gap-5 content-start min-w-0">
      <div className="card p-4 flex flex-wrap items-center gap-3">
        <div className="min-w-0 mr-auto">
          <h2 className="display text-lg font-semibold break-words">{current.label}</h2>
          <div className="text-xs text-subtle mt-0.5">Saved {fmtTime(current.savedAt)} · {current.origin === 'sample' ? 'sample data' : current.origin}</div>
        </div>
        <button className="btn btn-sm" onClick={() => download(`evidence-${bundle?.runId ?? current.id}.json`, JSON.stringify(current.bundle, null, 2))}><Download size={14} /> JSON</button>
        <button className="btn btn-sm" disabled={!bundle} onClick={() => bundle && download(`evidence-${bundle.runId}.md`, evidenceReport(bundle, ver ?? undefined), 'text/markdown')}><Download size={14} /> Report</button>
        <button className="btn btn-sm btn-danger" aria-label="Delete bundle" onClick={onDelete}><Trash2 size={14} /></button>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div className="card p-4">
          <div className="flex items-center gap-2 text-[13px] text-muted">{ver && ver.ok ? <ShieldCheck size={16} className="text-success" /> : <ShieldAlert size={16} className={ver ? 'text-danger' : 'text-subtle'} />}Integrity</div>
          <div className="font-semibold mt-1.5">{integrityLabel}</div>
          <p className="text-xs text-subtle mt-1">SHA-256 recomputed from this bundle's content. Proves the bytes are unchanged.</p>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-2 text-[13px] text-muted"><ShieldCheck size={16} className="text-subtle" />Signature</div>
          <div className="font-semibold mt-1.5">{!ver ? 'Checking…' : !ver.signature.present ? 'Unsigned' : ver.signature.valid ? 'Valid signature' : 'Invalid signature'}</div>
          <p className="text-xs text-subtle mt-1">{ver?.signature.present && ver.signature.signer ? <>Signer <span className="mono">{ver.signature.signer.slice(0, 8)}…{ver.signature.signer.slice(-6)}</span>. Shows control of a key, not who owns it.</> : 'No signer. Anyone could have produced this file.'}</p>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-2 text-[13px] text-muted"><ShieldCheck size={16} className="text-subtle" />Deliverable quality</div>
          <div className="font-semibold mt-1.5">Not established</div>
          <p className="text-xs text-subtle mt-1">Passing checks only means declared, mechanical rules held. It says nothing about truth or quality.</p>
        </div>
      </div>

      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'summary', label: 'Summary' }, { id: 'checks', label: 'Checks' }, { id: 'files', label: 'Files' }, { id: 'signature', label: 'Signature and chain' }, { id: 'compare', label: 'Compare' }, { id: 'report', label: 'Report' }, { id: 'share', label: 'Reports to share' }]} />

      {tab === 'summary' && ver && (
        <div className="grid gap-5">
          <Panel title="Verification" aside={<StatusBadge status={ver.ok ? 'PASS' : 'FAIL'} />}>
            {ver.schemaIssues.map((i) => <div key={i} className="text-danger text-sm">{i}</div>)}
            {ver.schemaOk && <div className="text-sm text-muted grid gap-1.5"><div className="flex flex-wrap gap-2">Recomputed <CopyValue value={ver.actualHash ?? ''} /></div><div className="flex flex-wrap gap-2">Stored <CopyValue value={ver.expectedHash ?? ''} /></div></div>}
            {ver.consistencyIssues.map((i) => <div key={i} className="text-warn text-sm mt-1">{i}</div>)}
          </Panel>
          {bundle && (
            <Panel title="Metadata">
              <dl>
                <Row k="Result"><b>{bundle.result}</b></Row>
                <Row k="Verdict reason">{bundle.verdictReason}</Row>
                <Row k="Job">{bundle.jobId}{bundle.chainId ? ` · chain ${bundle.chainId}` : ''}</Row>
                <Row k="Contract">{bundle.contractAddress ?? 'not tied to a contract'}</Row>
                <Row k="Evaluator">{bundle.evaluatorId} · config v{bundle.evaluatorConfigVersion}</Row>
                <Row k="Generated">{fmtTime(bundle.timestamp)}</Row>
                <Row k="Schema">{bundle.schemaVersion} · ArcPilot {bundle.arcpilotVersion}</Row>
                <Row k="Run">{bundle.runId}</Row>
                <Row k="Deliverable SHA-256"><CopyValue value={bundle.deliverableHash} /></Row>
                <Row k="Config hash"><CopyValue value={bundle.configHash} /></Row>
                <Row k="Integrity hash"><CopyValue value={bundle.integrity.hash} /></Row>
                <Row k="Suggested bytes32 reason"><CopyValue value={bundle.suggestedReason} /></Row>
              </dl>
            </Panel>
          )}
          {bundle && (
            <Panel title="Check a deliverable against this bundle">
              <Field label="Paste the deliverable exactly as submitted" hint="Whitespace and line endings change the hash.">
                <textarea className="input mono text-xs" rows={4} spellCheck={false} value={probe} onChange={(e) => setProbe(e.target.value)} />
              </Field>
              {probeHash && <div className="flex flex-wrap items-center gap-3 text-sm mt-3"><StatusBadge status={probeHash === bundle.deliverableHash ? 'PASS' : 'FAIL'} /> {probeHash === bundle.deliverableHash ? 'These bytes match the deliverable hash recorded in the bundle.' : 'These bytes do NOT match the recorded deliverable hash.'}</div>}
            </Panel>
          )}
        </div>
      )}
      {tab === 'summary' && !ver && <p className="text-sm text-muted">Verifying…</p>}

      {tab === 'checks' && (bundle ? <Panel title={`Individual rule results (${bundle.checks.length})`}><div className="-m-4"><RuleResults checks={bundle.checks} /></div></Panel> : <p className="text-sm text-muted">The bundle did not pass schema validation, so its checks cannot be shown.</p>)}

      {tab === 'signature' && (bundle ? <SignatureAndBinding id={current.id} bundle={bundle} ver={ver} onChecks={setBinding} /> : <p className="text-sm text-muted">The bundle did not pass schema validation.</p>)}

      {tab === 'files' && (bundle ? <FilesTab bundle={bundle} report={filesReport} onReport={setFilesReport} /> : <p className="text-sm text-muted">The bundle did not pass schema validation.</p>)}

      {tab === 'share' && (bundle && ver ? <ShareTab bundle={bundle} ver={ver} extras={{ files: filesReport ?? undefined, binding: binding ?? undefined }} /> : <p className="text-sm text-muted">No report: the bundle did not pass schema validation.</p>)}

      {tab === 'compare' && (
        <Panel title="Compare with another bundle" aside={<GitCompare size={15} />}>
          {list.length < 2 ? <p className="text-sm text-muted">Add a second bundle to compare. Generate one from another scenario or import a file.</p> : (
            <div className="grid gap-3">
              <select className="input max-w-md" aria-label="Bundle to compare" value={cmp} onChange={(e) => setCmp(e.target.value)}>
                <option value="">Select…</option>
                {list.filter((e) => e.id !== current.id).map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
              </select>
              {other && (diffs.length === 0 ? <p className="text-sm text-muted">No differences in the compared fields.</p> : (
                <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Field</th><th>This bundle</th><th>Other bundle</th></tr></thead>
                  <tbody>{diffs.map((d) => <tr key={d.field}><td className="mono text-xs">{d.field}</td><td className="mono text-xs break-all">{String(d.a)}</td><td className="mono text-xs break-all">{String(d.b)}</td></tr>)}</tbody></table></div>
              ))}
            </div>
          )}
        </Panel>
      )}

      {tab === 'report' && (bundle ? <Code maxH="max-h-[520px]">{evidenceReport(bundle, ver ?? undefined)}</Code> : <p className="text-sm text-muted">No report: the bundle did not pass schema validation.</p>)}
    </div>
  )
}
