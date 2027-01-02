import { useRef, useState } from 'react'
import { FileSearch, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { MAX_FILES, MAX_TOTAL_BYTES, verifyFiles, type FileCheckReport, type FileStatus } from '@/engine/evidenceFiles'
import type { EvidenceBundle } from '@/engine/types'
import { Field, Notice, Panel } from '@/ui/primitives'

const TONE: Record<FileStatus, string> = { verified: 'badge badge-pass', corrupted: 'badge badge-fail', missing: 'badge badge-fail', ambiguous: 'badge badge-warn', 'invalid-entry': 'badge badge-warn', unexpected: 'badge badge-warn' }

/** Check the files of a file-submission deliverable against the manifest inside it. Everything runs in this browser tab. */
export default function FilesTab({ bundle, report, onReport }: { bundle: EvidenceBundle; report: FileCheckReport | null; onReport: (r: FileCheckReport | null) => void }) {
  const [deliverable, setDeliverable] = useState('')
  const [manifestPath, setManifestPath] = useState('files')
  const [picked, setPicked] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const deliverableInput = useRef<HTMLInputElement>(null)

  const loadDeliverable = async (f: File | undefined) => {
    if (!f) return
    if (f.size > 5 * 1024 * 1024) { toast.error('The deliverable file is larger than 5 MB.'); return }
    setDeliverable(await f.text())
    onReport(null)
  }

  const run = async () => {
    setBusy(true)
    try {
      const files = []
      let total = 0
      for (const f of picked) {
        total += f.size
        if (files.length >= MAX_FILES || total > MAX_TOTAL_BYTES) break
        files.push({ name: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, bytes: new Uint8Array(await f.arrayBuffer()) })
      }
      const r = picked.length > MAX_FILES || picked.reduce((n, f) => n + f.size, 0) > MAX_TOTAL_BYTES
        ? await verifyFiles({ deliverableText: deliverable, bundleDeliverableHash: bundle.deliverableHash, manifestPath, files: picked.map((f) => ({ name: f.name, bytes: new Uint8Array(0) })) })
        : await verifyFiles({ deliverableText: deliverable, bundleDeliverableHash: bundle.deliverableHash, manifestPath, files })
      onReport(r)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read the files.')
    } finally { setBusy(false) }
  }

  return (
    <div className="grid gap-5">
      <Notice tone="info" title="Missing and corrupted file detection">
        For a file-submission deliverable whose JSON lists files with a SHA-256 each. Choose the deliverable JSON, then the files you received. Each manifest entry becomes verified, corrupted (same name, different bytes), missing, or ambiguous, and any extra file is reported. Nothing is uploaded: the hashes are computed in this tab.
      </Notice>
      <Panel title="1. The deliverable (manifest)">
        <div className="grid gap-3">
          <Field label="Deliverable JSON" hint="Paste it exactly as submitted, or choose the file.">
            <textarea className="input mono text-xs" rows={5} spellCheck={false} value={deliverable} onChange={(e) => { setDeliverable(e.target.value); onReport(null) }} />
          </Field>
          <div className="flex flex-wrap items-end gap-3">
            <input ref={deliverableInput} type="file" accept=".json,application/json" className="sr-only" aria-label="Choose the deliverable JSON file" onChange={(e) => void loadDeliverable(e.target.files?.[0])} />
            <button className="btn btn-sm" onClick={() => deliverableInput.current?.click()}><Upload size={14} /> Choose JSON file</button>
            <div className="w-56"><Field label="Manifest path in the JSON"><input className="input mono" value={manifestPath} onChange={(e) => { setManifestPath(e.target.value); onReport(null) }} /></Field></div>
          </div>
        </div>
      </Panel>
      <Panel title="2. The files you received">
        <div className="flex flex-wrap items-center gap-3">
          <input ref={fileInput} type="file" multiple className="sr-only" aria-label="Choose the files to check" onChange={(e) => { setPicked(Array.from(e.target.files ?? [])); onReport(null) }} />
          <button className="btn btn-sm" onClick={() => fileInput.current?.click()}><Upload size={14} /> Choose files</button>
          <span className="text-sm text-muted">{picked.length ? `${picked.length} file${picked.length === 1 ? '' : 's'} chosen` : 'No files chosen'}</span>
          <button className="btn btn-primary btn-sm ml-auto" disabled={busy || !deliverable.trim()} onClick={() => void run()}><FileSearch size={14} /> {busy ? 'Checking…' : 'Check files'}</button>
        </div>
        <p className="text-xs text-subtle mt-2">Up to {MAX_FILES} files and {MAX_TOTAL_BYTES / 1048576} MB in total. Files are matched by name; if the manifest has folders and your files do not, they are matched by base name.</p>
      </Panel>
      {report && (
        <Panel title="Result" aside={<span className={report.error ? 'badge badge-fail' : report.ok ? 'badge badge-pass' : 'badge badge-fail'}>{report.error ? 'COULD NOT CHECK' : report.ok ? 'ALL LISTED FILES VERIFIED' : 'PROBLEMS FOUND'}</span>}>
          {report.deliverableMatchesBundle !== null && (
            <p className={`text-sm mb-3 ${report.deliverableMatchesBundle ? 'text-muted' : 'text-danger'}`}>{report.deliverableMatchesBundle ? 'This deliverable JSON matches the deliverable hash recorded in the bundle.' : 'This deliverable JSON does NOT match the deliverable hash recorded in the bundle, so the manifest may not be the one that was evaluated.'}</p>
          )}
          {report.error ? <p className="text-danger text-sm">{report.error}</p> : (
            <>
              <div className="flex flex-wrap gap-2 mb-3 text-xs">
                {(Object.keys(report.counts) as FileStatus[]).map((k) => <span key={k} className={TONE[k]}>{report.counts[k]} {k}</span>)}
              </div>
              <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Path</th><th>Status</th><th>Detail</th></tr></thead>
                <tbody>{report.entries.map((e, i) => (
                  <tr key={`${e.path}-${i}`}><td className="mono text-xs break-all">{e.path}</td><td><span className={TONE[e.status]}>{e.status.toUpperCase()}</span></td>
                    <td className="text-sm text-muted">{e.detail}{e.status === 'corrupted' && <div className="mono text-[11px] break-all mt-1">expected {e.expected}<br />actual {e.actual}</div>}</td></tr>
                ))}</tbody></table></div>
            </>
          )}
        </Panel>
      )}
    </div>
  )
}
