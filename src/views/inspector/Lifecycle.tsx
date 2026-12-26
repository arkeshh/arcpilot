import { Check } from 'lucide-react'
import type { JobEvent } from '@/chain/erc8183'
import type { JobState } from '@/engine/types'
import { fmtUnix } from '@/ui/primitives'

const MAIN: JobState[] = ['Open', 'Funded', 'Submitted']
const TERMINALS: JobState[] = ['Completed', 'Rejected', 'Expired']
const EVENT_FOR: Partial<Record<JobState, string>> = { Open: 'JobCreated', Funded: 'JobFunded', Submitted: 'JobSubmitted', Completed: 'JobCompleted', Rejected: 'JobRejected', Expired: 'JobExpired' }
const ORDER: JobState[] = ['Open', 'Funded', 'Submitted', 'Completed', 'Rejected', 'Expired']

/** Open → Funded → Submitted → Completed / Rejected / Expired, with the current on-chain state highlighted. */
export default function Lifecycle({ current, events = [] }: { current: JobState; events?: JobEvent[] }) {
  const at = (s: JobState) => events.find((e) => e.name === EVENT_FOR[s])?.timestamp
  const seen = (s: JobState) => events.some((e) => e.name === EVENT_FOR[s])
  const reached = (s: JobState) => MAIN.includes(s) && (seen(s) || s === 'Open' || (!TERMINALS.includes(current) && ORDER.indexOf(s) <= ORDER.indexOf(current)))

  const Node = ({ s }: { s: JobState }) => {
    const isCurrent = s === current
    const done = !isCurrent && reached(s)
    const t = at(s)
    return (
      <div
        className={`card-inner px-3 py-2.5 min-w-[120px] ${isCurrent ? '!border-[var(--accent)]' : ''} ${!isCurrent && !done ? 'opacity-55' : ''}`}
        aria-current={isCurrent ? 'step' : undefined}
      >
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          {done && <Check size={14} className="text-success" />}
          {s}
          {isCurrent && <span className="badge badge-sample ml-auto">NOW</span>}
        </div>
        <div className="mono text-[11px] text-subtle mt-0.5">{t ? fmtUnix(t) : isCurrent ? 'current state' : done ? 'passed' : '—'}</div>
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2" role="list" aria-label="Job lifecycle">
      {MAIN.map((s, i) => (
        <div key={s} className="flex items-center gap-2" role="listitem">
          <Node s={s} />
          {i < MAIN.length && <span className="text-subtle">→</span>}
        </div>
      ))}
      <div className="grid gap-1.5" role="listitem">
        {TERMINALS.map((s) => <Node key={s} s={s} />)}
      </div>
    </div>
  )
}
