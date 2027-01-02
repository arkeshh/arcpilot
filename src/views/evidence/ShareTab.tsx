import { useState } from 'react'
import { Download } from 'lucide-react'
import { DEFAULT_SHARE_OPTIONS, buildShareReport, buildVerificationReport, shareReportMarkdown, verificationReportMarkdown, type ReportExtras, type ShareOptions } from '@/engine/evidenceReports'
import type { VerificationReport } from '@/engine/evidence'
import type { EvidenceBundle } from '@/engine/types'
import { Code, Notice, Panel, download } from '@/ui/primitives'

const OPTIONS: Array<{ key: keyof ShareOptions; label: string; hint: string }> = [
  { key: 'redactAddresses', label: 'Replace addresses with placeholders', hint: 'Wallet and contract addresses become [address-1], [address-2]. The same address always gets the same placeholder.' },
  { key: 'omitValues', label: 'Remove expected and actual values', hint: 'These can echo pieces of the deliverable.' },
  { key: 'omitExplanations', label: 'Remove rule explanations', hint: 'Explanations can quote deliverable content.' },
  { key: 'omitLabels', label: 'Use rule ids instead of labels', hint: 'Labels are written by the evaluator author and are usually safe; hide them if they are not.' },
]

/** Downloadable verification report (full) and a share-safe copy with the private parts removed. */
export default function ShareTab({ bundle, ver, extras }: { bundle: EvidenceBundle; ver: VerificationReport; extras: ReportExtras }) {
  const [opts, setOpts] = useState<ShareOptions>(DEFAULT_SHARE_OPTIONS)
  const full = buildVerificationReport(bundle, ver, extras)
  const share = buildShareReport(bundle, ver, opts, extras)
  const id = bundle.runId

  return (
    <div className="grid gap-5">
      <Panel title="Verification report" aside={<span className={full.overall === 'verified' ? 'badge badge-pass' : 'badge badge-fail'}>{full.overall.toUpperCase()}</span>}>
        <p className="text-sm text-muted mb-3">The complete record of what was checked: integrity and schema, signature, the comparison with an inspected job and the file check if you ran them, every rule result, and how to reproduce it. It contains everything in the bundle, so share it only with people who may see the bundle.</p>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-sm" onClick={() => download(`verification-${id}.json`, JSON.stringify(full, null, 2))}><Download size={14} /> JSON</button>
          <button className="btn btn-sm" onClick={() => download(`verification-${id}.md`, verificationReportMarkdown(full), 'text/markdown')}><Download size={14} /> Markdown</button>
        </div>
        <p className="text-xs text-subtle mt-3">The report includes the file check {extras.files ? 'you ran' : '(not run: use the Files tab first)'} and the onchain comparison {extras.binding ? 'currently loaded' : '(not loaded: open the Signature and chain tab first)'}.</p>
      </Panel>

      <Panel title="Share-safe report">
        <Notice tone="warn" title="Check the result before you send it">
          This removes the parts listed below, but you are responsible for what you send. The deliverable hash and job id are kept, and a hash can sometimes be guessed for short or predictable content. A redacted copy cannot be re-verified on its own.
        </Notice>
        <div className="grid gap-2 mt-4">
          {OPTIONS.map((o) => (
            <label key={o.key} className="flex items-start gap-2.5 text-sm">
              <input type="checkbox" className="mt-1" checked={opts[o.key]} onChange={(e) => setOpts({ ...opts, [o.key]: e.target.checked })} />
              <span><span className="font-medium">{o.label}</span><span className="block text-xs text-subtle">{o.hint}</span></span>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 mt-4">
          <button className="btn btn-primary btn-sm" onClick={() => download(`share-${id}.md`, shareReportMarkdown(share), 'text/markdown')}><Download size={14} /> Markdown</button>
          <button className="btn btn-sm" onClick={() => download(`share-${id}.json`, JSON.stringify(share, null, 2))}><Download size={14} /> JSON</button>
        </div>
        <div className="mt-4"><Code maxH="max-h-[360px]">{shareReportMarkdown(share)}</Code></div>
      </Panel>
    </div>
  )
}
