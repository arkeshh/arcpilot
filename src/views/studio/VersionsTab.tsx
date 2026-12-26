import { useMemo, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { diffConfigs } from '@/engine/reports'
import type { EvaluatorConfig } from '@/engine/types'
import { useStore } from '@/store/store'
import { Code, CopyValue, EmptyState, fmtTime } from '@/ui/primitives'
import { History } from 'lucide-react'

export default function VersionsTab({ configId, onRestore }: { configId: string; onRestore: (c: EvaluatorConfig) => void }) {
  const versions = useStore((s) => s.versions[configId] ?? [])
  const [a, setA] = useState<number | null>(null)
  const [b, setB] = useState<number | null>(null)
  const latest = versions[versions.length - 1]?.version
  const va = versions.find((v) => v.version === (a ?? (versions.length > 1 ? versions[versions.length - 2].version : latest)))
  const vb = versions.find((v) => v.version === (b ?? latest))
  const diff = useMemo(() => (va && vb ? diffConfigs(va.config, vb.config) : []), [va, vb])

  if (versions.length === 0) return <EmptyState icon={History} title="No saved versions yet" body="Save the evaluator to create version 1. Each later save that changes behaviour creates a new version." />

  return (
    <div className="grid gap-4">
      <div className="card overflow-x-auto">
        <table className="tbl">
          <thead><tr><th>Version</th><th>Saved</th><th>Rules</th><th>Config hash</th><th /></tr></thead>
          <tbody>
            {[...versions].reverse().map((v) => (
              <tr key={v.version}>
                <td className="mono">v{v.version}</td>
                <td className="text-muted">{fmtTime(v.savedAt)}</td>
                <td>{v.config.rules.length}</td>
                <td>{v.hash ? <CopyValue value={v.hash} /> : <span className="text-subtle">not computed</span>}</td>
                <td className="text-right"><button className="btn btn-sm" onClick={() => onRestore(v.config)}><RotateCcw size={14} /> Load into editor</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {versions.length > 1 && (
        <div className="card p-4 grid gap-3">
          <div className="eyebrow">Compare versions</div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <select className="input !w-auto" aria-label="Base version" value={va?.version} onChange={(e) => setA(Number(e.target.value))}>
              {versions.map((v) => <option key={v.version} value={v.version}>v{v.version}</option>)}
            </select>
            <span className="text-subtle">compared with</span>
            <select className="input !w-auto" aria-label="Target version" value={vb?.version} onChange={(e) => setB(Number(e.target.value))}>
              {versions.map((v) => <option key={v.version} value={v.version}>v{v.version}</option>)}
            </select>
          </div>
          {diff.length === 0 ? (
            <p className="text-sm text-muted">No rule differences between these versions (name or description may differ).</p>
          ) : (
            <div className="grid gap-2">
              {diff.map((d) => (
                <div key={d.ruleId} className="card-inner p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <span className={`badge ${d.kind === 'added' ? 'badge-pass' : d.kind === 'removed' ? 'badge-fail' : 'badge-warn'}`}>{d.kind.toUpperCase()}</span>
                    <span className="font-medium">{d.label}</span>
                    <span className="mono text-xs text-subtle">{d.ruleId}</span>
                  </div>
                  {d.kind === 'changed' && (
                    <div className="grid gap-2 sm:grid-cols-2 mt-2">
                      <Code maxH="max-h-40">{JSON.stringify(d.before?.config, null, 2)}</Code>
                      <Code maxH="max-h-40">{JSON.stringify(d.after?.config, null, 2)}</Code>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
