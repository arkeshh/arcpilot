import { useState } from 'react'
import type { MachineOptions } from '@/engine/types'
import { Notice, PageHeader, Tabs } from '@/ui/primitives'
import LocalModelTab from './LocalModelTab'
import MatrixTab from './MatrixTab'
import OnchainTab from './OnchainTab'

type Tab = 'matrix' | 'local' | 'onchain'

export default function ConformanceTester() {
  const [tab, setTab] = useState<Tab>('matrix')
  const [strict, setStrict] = useState(true)
  const [profile, setProfile] = useState<'draft' | 'arc-reference'>('draft')
  const options: MachineOptions = { strictExpiry: strict, profile }

  return (
    <div>
      <PageHeader title="Conformance Center" subtitle="The ERC-8183 draft against what the Arc reference contract was observed to do. Local simulation and on-chain verification are kept separate on purpose." />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'matrix', label: 'Conformance matrix' }, { id: 'local', label: 'Model cases (simulation)' }, { id: 'onchain', label: 'On-chain probes (eth_call)' }]} />
        {tab !== 'matrix' && (
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm text-muted min-h-[44px]">
              Model
              <select className="input !w-auto" aria-label="Model profile" value={profile} onChange={(e) => setProfile(e.target.value as 'draft' | 'arc-reference')}>
                <option value="draft">ERC-8183 draft text</option>
                <option value="arc-reference">Arc reference implementation</option>
              </select>
            </label>
            <label className={`flex items-center gap-2 text-sm min-h-[44px] ${profile === 'draft' ? 'text-muted' : 'text-subtle'}`} title="The draft text does not say whether submit, complete or reject are blocked after expiredAt.">
              <input type="checkbox" checked={strict} disabled={profile !== 'draft'} onChange={(e) => setStrict(e.target.checked)} />
              Strict expiry (draft model only)
            </label>
          </div>
        )}
      </div>
      {tab === 'matrix' && <MatrixTab />}
      {tab === 'local' && (
        <>
          <div className="mb-4"><Notice title="Simulation only">{profile === 'draft' ? "These cases test ArcPilot's local model of the ERC-8183 draft text." : "These cases test ArcPilot's model of the behaviour observed in the verified Arc reference implementation (setBudget by the provider only, zero-budget fund, no expiry check on submit, complete and reject)."} Passing them does not prove that any deployed contract is correct or secure.</Notice></div>
          <LocalModelTab options={options} />
        </>
      )}
      {tab === 'onchain' && <OnchainTab options={options} />}
    </div>
  )
}
