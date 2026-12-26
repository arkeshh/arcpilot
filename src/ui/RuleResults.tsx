import { canonicalize } from '@/engine/hash'
import type { RuleResult } from '@/engine/types'
import { StatusBadge } from './primitives'

const show = (v: unknown) => {
  const s = typeof v === 'string' ? v : canonicalize(v)
  return s.length > 140 ? s.slice(0, 140) + '…' : s
}

/** Per-rule results: ID, type, version, expected, actual, result and explanation. */
export default function RuleResults({ checks }: { checks: RuleResult[] }) {
  if (checks.length === 0) return <p className="text-sm text-muted p-3">No rules were executed.</p>
  return (
    <div className="overflow-x-auto">
      <table className="tbl min-w-[760px]">
        <thead>
          <tr>
            <th>Rule</th>
            <th>Expected</th>
            <th>Actual</th>
            <th>Result</th>
            <th>Explanation</th>
          </tr>
        </thead>
        <tbody>
          {checks.map((c) => (
            <tr key={c.ruleId}>
              <td>
                <div className="font-medium">{c.label}</div>
                <div className="mono text-[11px] text-subtle">{c.ruleId} · {c.type} · v{c.version}</div>
              </td>
              <td className="mono text-xs max-w-[220px] break-words" title={canonicalize(c.expected)}>{show(c.expected)}</td>
              <td className="mono text-xs max-w-[220px] break-words" title={canonicalize(c.actual)}>{show(c.actual)}</td>
              <td><StatusBadge status={c.result} /></td>
              <td className="text-muted text-pretty max-w-[300px]">{c.explanation}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
