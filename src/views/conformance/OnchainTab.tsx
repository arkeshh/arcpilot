import { useState } from 'react'
import { Download, Radar } from 'lucide-react'
import { makeClient, probeAction, PROFILE_NOTES, STRANGER_ADDRESS, type AbiProfile, type ProbeResult } from '@/chain/erc8183'
import { applyAction, rolesOf } from '@/engine/jobMachine'
import { ACTIONS, ROLES, type Action, type Address, type MachineOptions, type Role } from '@/engine/types'
import { useNav } from '@/nav'
import { EmptyState, Field, Notice, StatusBadge, download } from '@/ui/primitives'
import { useSession } from '../inspector/session'

interface Row {
  action: Action
  role: Role
  caller: Address
  model: 'accepts' | 'rejects'
  modelDetail: string
  chain: ProbeResult
}

/**
 * Compares the local model with the real contract using eth_call. No transaction is signed or sent and no
 * state changes. The caller address is only used as the `from` of a simulated call.
 */
export default function OnchainTab({ options }: { options: MachineOptions }) {
  const s = useSession()
  const go = useNav()
  const [profile, setProfile] = useState<AbiProfile>(s.deployment?.detectedProfile ?? 'arc-reference')
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  if (s.status !== 'done' || !s.job || !s.rpcUrl) {
    return (
      <EmptyState
        icon={Radar}
        title="Inspect a real job first"
        body="On-chain verification compares the model with a contract using that job's real state. Pick a network, contract and job ID in the Job Inspector, then come back."
        action={<button className="btn btn-primary" onClick={() => go('inspector')}>Open the Job Inspector</button>}
      />
    )
  }
  const { job, blockTimestamp } = s.job
  const contract = s.form.contract as Address

  const callerFor = (r: Role): Address => (r === 'client' ? job.client : r === 'provider' ? job.provider : r === 'evaluator' ? job.evaluator : STRANGER_ADDRESS)

  const runAll = async () => {
    setBusy(true)
    setErr(null)
    try {
      const client = makeClient(s.rpcUrl!)
      const out: Row[] = []
      for (const action of ACTIONS) {
        for (const role of ROLES) {
          if (role === 'provider' && job.provider === '0x0000000000000000000000000000000000000000') continue
          const from = callerFor(role)
          const args = { provider: '0x0000000000000000000000000000000000000001', amount: job.budget === '0' ? '1000000' : job.budget, expectedBudget: job.budget }
          const m = applyAction(job, action, rolesOf(job, from), blockTimestamp, args, options)
          // Pace the calls, and slow down after an RPC error so a rate-limited node can recover.
          if (out.length > 0) await new Promise((r) => setTimeout(r, out[out.length - 1].chain.outcome === 'unavailable' ? 1500 : 350))
          const chain = await probeAction(client, contract, { action, from, jobId: BigInt(job.id), profile, provider: args.provider as Address, amount: BigInt(args.amount), expectedBudget: BigInt(args.expectedBudget) })
          out.push({ action, role, caller: from, model: m.ok ? 'accepts' : 'rejects', modelDetail: m.ok ? 'would succeed' : m.message, chain })
          setRows([...out])
        }
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const agrees = (r: Row) => (r.chain.outcome === 'success') === (r.model === 'accepts')
  const unavailableCount = rows.filter((r) => r.chain.outcome === 'unavailable').length
  const diverge = rows.filter((r) => r.chain.outcome !== 'unavailable' && !agrees(r))

  return (
    <div className="grid gap-5">
      <div className="card p-4 grid gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="badge badge-pass">LIVE CHAIN DATA</span>
          <span className="text-sm text-muted">Job #{job.id} is <b className="text-ink">{job.state}</b> on chain {s.chainId}. Chain time {blockTimestamp}.</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] items-end">
          <Field label="ABI profile" hint={PROFILE_NOTES[profile]}>
            <select className="input" value={profile} onChange={(e) => setProfile(e.target.value as AbiProfile)}>
              <option value="arc-reference">Arc reference implementation</option>
              <option value="spec-draft">ERC-8183 draft text</option>
            </select>
          </Field>
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={busy} onClick={() => void runAll()}><Radar size={16} /> {busy ? 'Probing…' : 'Probe every role and action'}</button>
            <button className="btn" disabled={rows.length === 0} onClick={() => download('arcpilot-onchain-probe.json', JSON.stringify({ contract, chainId: s.chainId, jobId: job.id, jobState: job.state, blockTimestamp, profile, model: options, rows }, null, 2))}><Download size={16} /> Export</button>
          </div>
        </div>
        {err && <Notice tone="warn">{err}</Notice>}
        {['Completed', 'Rejected', 'Expired'].includes(job.state) && (
          <Notice title="This job is in a terminal state">
            Every write reverts on a finished job, so model and contract will agree almost trivially. Inspect a job that is Open, Funded or Submitted for a meaningful comparison.
          </Notice>
        )}
      </div>

      {rows.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {busy ? (
              <span className="badge">PROBING…</span>
            ) : unavailableCount > 0 ? (
              <span className="badge badge-warn">INCOMPLETE: {unavailableCount} RPC ERROR(S)</span>
            ) : (
              <span className={`badge ${diverge.length ? 'badge-warn' : 'badge-pass'}`}>{diverge.length ? `${diverge.length} DIFFERENCE(S) FOUND` : 'MODEL AND CONTRACT AGREE'}</span>
            )}
            <span className="text-muted">{rows.length} simulated calls{busy ? ' so far' : ''} · {unavailableCount} unavailable</span>
          </div>
          <div className="card overflow-x-auto">
            <table className="tbl min-w-[860px]">
              <thead><tr><th>Action</th><th>Caller role</th><th>Model predicts</th><th>Contract (eth_call)</th><th>Agreement</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.action}-${r.role}`}>
                    <td className="font-medium mono text-xs">{r.action}</td>
                    <td>{r.role}</td>
                    <td className="text-muted max-w-[260px]"><b className="text-ink">{r.model}</b> · {r.modelDetail}</td>
                    <td className="text-muted max-w-[300px]"><b className="text-ink">{r.chain.outcome}</b> · {r.chain.message}</td>
                    <td>{r.chain.outcome === 'unavailable' ? <span className="badge badge-warn">N/A</span> : <StatusBadge status={agrees(r) ? 'PASS' : 'FAIL'} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Notice tone="warn" title="Read this before trusting a result">
        A difference means the model and this contract disagree for this job's current state. It can be a real deviation from the draft, or something the model cannot see: token balances and allowances (fund), hooks, access control, or behaviour the draft text leaves open (for example whether submit or complete are blocked after expiry). Agreement on one job does not prove a contract is secure or conformant.
      </Notice>
    </div>
  )
}
