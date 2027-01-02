import { useRef, useState } from 'react'
import { Download, ExternalLink, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { useNetworkStatus } from '@/hooks/useNetworkStatus'
import { ARCPILOT_VERSION } from '@/engine/types'
import { getChain } from '@/onchain-facts'
import { actions, getState, isAcceptableRpcUrl, useStore } from '@/store/store'
import { rpcFor } from '@/chain/rpc'
import { useConfirm } from '@/ui/confirm'
import { CopyValue, Dot, Field, Notice, PageHeader, Panel, Tabs, download, safeJson, MAX_IMPORT_CHARS } from '@/ui/primitives'

type Tab = 'general' | 'appearance' | 'network' | 'data' | 'about'

function General() {
  const settings = useStore((s) => s.settings)
  const [name, setName] = useState(settings.workspaceName)
  const dirty = name.trim() !== settings.workspaceName
  return (
    <Panel title="Workspace">
      <form
        className="grid gap-4 max-w-[480px]"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return toast.error('The workspace needs a name')
          actions.setSettings({ workspaceName: name })
          toast.success('Workspace renamed')
        }}
      >
        <Field label="Workspace name" hint="Shown in the top bar. A workspace is the data saved in this browser: evaluators, runs, evidence and settings.">
          <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="flex gap-2">
          <button className="btn btn-primary" type="submit" disabled={!dirty}>Save</button>
          <button className="btn" type="button" disabled={!dirty} onClick={() => setName(settings.workspaceName)}>Cancel</button>
        </div>
      </form>
    </Panel>
  )
}

function Appearance() {
  const theme = useStore((s) => s.theme)
  const collapsed = useStore((s) => s.settings.sidebarCollapsed)
  return (
    <Panel title="Appearance">
      <div className="grid gap-5 max-w-[480px]">
        <Field label="Theme">
          <select className="input" value={theme} onChange={(e) => actions.setTheme(e.target.value === 'light' ? 'light' : 'dark')}>
            <option value="dark">Dark (default)</option>
            <option value="light">Light</option>
          </select>
        </Field>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1 size-4 accent-[var(--accent)]" checked={collapsed} onChange={(e) => actions.setSettings({ sidebarCollapsed: e.target.checked })} />
          <span><span className="font-medium text-ink-2">Collapse the sidebar on large screens</span><span className="block text-xs text-subtle">Shows icons only. On phones the sidebar is always a drawer.</span></span>
        </label>
      </div>
    </Panel>
  )
}

function Network() {
  const net = useNetworkStatus()
  const lookback = useStore((s) => s.settings.eventLookback)
  const [value, setValue] = useState(String(lookback))
  const chain = getChain(5042002)
  const customRpc = useStore((s) => s.settings.arcTestnetRpc)
  const [rpcText, setRpcText] = useState(customRpc)
  const rpcOk = rpcText === '' || isAcceptableRpcUrl(rpcText.trim())
  const valid = /^\d+$/.test(value) && Number(value) >= 1000 && Number(value) <= 5_000_000
  return (
    <div className="grid gap-4">
      <Panel title="Arc Testnet" aside={<span className="badge badge-pass">READ-ONLY</span>}>
        <div className="grid gap-3 text-sm">
          <div className="flex items-center gap-2" role="status">
            <Dot tone={net.isSuccess ? 'success' : net.isError ? 'danger' : 'idle'} />
            {net.isSuccess ? `Connected, block ${net.data.block.toString()}, chain ID ${net.data.id}` : net.isError ? 'The public RPC did not answer' : 'Checking the RPC…'}
            <button className="btn btn-ghost btn-sm ml-auto" onClick={() => void net.refetch()}>Check again</button>
          </div>
          {chain && (
            <dl className="grid gap-2 sm:grid-cols-[140px_1fr]">
              <dt className="text-subtle">RPC in use</dt><dd><CopyValue value={(customRpc ? 'Custom RPC (hidden: it may contain a key)' : (rpcFor(5042002) ?? chain.rpcUrls[0]))} short={false} label="Copy RPC URL" /></dd>
              <dt className="text-subtle">Explorer</dt><dd><a className="text-accent hover:underline inline-flex items-center gap-1" href={chain.explorerBase} target="_blank" rel="noopener noreferrer">{chain.explorerBase}<ExternalLink size={12} /></a></dd>
            </dl>
          )}
          <Notice>ArcPilot reads the chain with eth_call, eth_getLogs and block reads. It never signs or sends a transaction. The public RPC is rate-limited, so heavy scans can be slow or report "incomplete".</Notice>
        </div>
      </Panel>
      <Panel title="Your own Arc Testnet RPC (optional)">
        <form
          className="grid gap-3 max-w-[560px]"
          onSubmit={(e) => {
            e.preventDefault()
            if (!rpcOk) return toast.error('Use an https URL (http only for localhost)')
            actions.setSettings({ arcTestnetRpc: rpcText.trim() })
            toast.success(rpcText.trim() ? 'Custom RPC saved' : 'Using the default RPC')
          }}
        >
          <Field label="RPC URL" hint="The public RPC rate-limits. A provider URL of your own avoids that. Requests go from your browser straight to this URL.">
            <input className="input mono" type="url" placeholder="https://…  (leave empty for the default)" value={rpcText} onChange={(e) => setRpcText(e.target.value)} aria-invalid={!rpcOk} autoComplete="off" spellCheck={false} />
          </Field>
          <Notice tone="warn" title="Know what you are trusting">A URL that contains a provider key is saved unencrypted in this browser, and an RPC you do not control can return false chain data. ArcPilot cannot tell. Never use a URL with a key you cannot rotate, and keep it out of backups you share.</Notice>
          <div className="flex gap-2">
            <button className="btn btn-primary" type="submit" disabled={!rpcOk || rpcText.trim() === customRpc}>Save</button>
            <button className="btn" type="button" disabled={!customRpc && !rpcText} onClick={() => { setRpcText(''); actions.setSettings({ arcTestnetRpc: '' }); toast.success('Using the default RPC') }}>Use the default</button>
          </div>
        </form>
      </Panel>
      <Panel title="Job inspection">
        <form
          className="grid gap-3 max-w-[480px]"
          onSubmit={(e) => {
            e.preventDefault()
            if (!valid) return toast.error('Enter a whole number from 1,000 to 5,000,000')
            actions.setSettings({ eventLookback: Number(value) })
            toast.success('Default lookback saved')
          }}
        >
          <Field label="Default event lookback (blocks)" hint="How far back from the chain head the Contract Inspector scans for a job's events. Older jobs need a larger value, and a larger value is slower.">
            <input className="input mono" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={!valid} />
          </Field>
          <div><button className="btn btn-primary" type="submit" disabled={!valid || Number(value) === lookback}>Save</button></div>
        </form>
      </Panel>
    </div>
  )
}

function LocalData() {
  const confirm = useConfirm()
  const fileRef = useRef<HTMLInputElement>(null)
  const s = useStore((x) => x)
  const bytes = new Blob([JSON.stringify(s)]).size
  const rows: Array<[string, number]> = [
    ['Evaluator configurations', s.configs.length],
    ['Saved versions', Object.values(s.versions).reduce((n, v) => n + v.length, 0)],
    ['Custom scenarios', s.customTests.length],
    ['Custom conformance cases', s.customConformance.length],
    ['Suite runs', s.runs.length],
    ['Evidence bundles', s.evidence.length],
    ['Inspected jobs', s.inspections.length],
    ['Registry deployments (incl. failed)', s.deployments.length],
    ['Registry transactions from Evaluator Studio', s.registrations.length],
  ]

  const exportAll = () => {
    download(`arcpilot-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(getState(), null, 2))
    toast.success('Backup downloaded')
  }
  const importFile = async (file: File) => {
    if (file.size > MAX_IMPORT_CHARS) return toast.error('That file is too large to import')
    const parsed = safeJson(await file.text())
    if (!parsed.ok) return toast.error(`Not valid JSON: ${parsed.error}`)
    const ok = await confirm({ title: 'Replace this workspace with the backup?', body: 'Everything currently saved in this browser is replaced. Download a backup first if you may need it.', confirmLabel: 'Replace workspace', destructive: true })
    if (!ok) return
    if (actions.importWorkspace(parsed.value)) toast.success('Workspace restored')
    else toast.error('That file is not an ArcPilot backup')
  }
  const wipe = async (title: string, body: string, run: () => void, done: string) => {
    if (await confirm({ title, body, confirmLabel: 'Delete', destructive: true })) {
      run()
      toast.success(done)
    }
  }

  return (
    <div className="grid gap-4">
      <Panel title="What is saved in this browser" aside={<span className="mono">{(bytes / 1024).toFixed(1)} KB</span>}>
        <table className="tbl"><tbody>{rows.map(([k, v]) => <tr key={k}><td className="text-muted">{k}</td><td className="mono text-right">{v}</td></tr>)}</tbody></table>
        <p className="text-xs text-subtle mt-3">Nothing is sent to a server. Clearing your browser data also clears this workspace, so keep a backup.</p>
      </Panel>
      <Panel title="Backup and restore">
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={exportAll}><Download size={15} />Export backup</button>
          <button className="btn" onClick={() => fileRef.current?.click()}><Upload size={15} />Import backup</button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" aria-label="Import backup file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f) }} />
        </div>
      </Panel>
      <Panel title="Delete data" aside={<span className="text-danger">Cannot be undone</span>}>
        <div className="grid gap-2 sm:grid-cols-2">
          <button className="btn btn-danger justify-start" disabled={s.runs.length === 0} onClick={() => void wipe('Delete all runs and baselines?', 'The Regression History is emptied and every baseline is removed.', () => actions.clearRuns(), 'Run history deleted')}>Delete run history</button>
          <button className="btn btn-danger justify-start" disabled={s.evidence.length === 0} onClick={() => void wipe('Delete all evidence bundles?', 'Bundles saved in the Evidence Vault are removed from this browser. Exported files are not affected.', () => actions.clearEvidence(), 'Evidence deleted')}>Delete evidence bundles</button>
          <button className="btn btn-danger justify-start" disabled={s.inspections.length === 0} onClick={() => void wipe('Delete the inspected-job list?', 'Only the list kept in this browser. Nothing on chain changes.', () => actions.clearInspections(), 'Inspection list deleted')}>Delete inspected jobs</button>
          <button className="btn btn-danger justify-start" disabled={s.deployments.length + s.registrations.length === 0} onClick={() => void wipe('Delete the deployment history?', 'Only the list kept in this browser. Contracts and transactions on Arc Testnet are not affected, and you can track an address again.', () => actions.clearDeployments(), 'Deployment history deleted')}>Delete deployment history ({s.deployments.length + s.registrations.length})</button>
          <button className="btn btn-danger justify-start" disabled={s.customTests.length + s.customConformance.length === 0} onClick={() => void wipe('Delete all custom scenarios and cases?', 'Built-in scenarios are not affected.', () => actions.clearCustomTests(), 'Custom tests deleted')}>Delete custom scenarios</button>
        </div>
        <div className="mt-4 pt-4 border-t border-line">
          <button className="btn btn-danger" onClick={() => void wipe('Reset the whole workspace?', 'Every evaluator, version, run, evidence bundle and setting is removed and the sample evaluator is restored.', () => actions.resetAll(), 'Workspace reset')}>Reset workspace</button>
        </div>
      </Panel>
    </div>
  )
}

function About() {
  return (
    <div className="grid gap-4">
      <Panel title="ArcPilot" aside={<span className="mono">v{ARCPILOT_VERSION}</span>}>
        <div className="grid gap-3 text-sm text-muted max-w-[70ch] text-pretty">
          <p>Build. Test. Verify. An independent developer workbench for testing ERC-8183 evaluators and inspecting job workflows on Arc Testnet.</p>
          <p>ArcPilot is an independent community project. It is not affiliated with, or endorsed by, Arc or Circle. ERC-8183 is a draft standard, and passing ArcPilot's checks does not prove a deployed contract is secure. It has not been independently audited.</p>
          <ul className="grid gap-1.5">
            <li><a className="inline-flex items-center gap-1.5 text-accent hover:underline" href="https://github.com/arkeshh/arcpilot" target="_blank" rel="noopener noreferrer">Source code on GitHub<ExternalLink size={12} /></a></li>
            <li><a className="inline-flex items-center gap-1.5 text-accent hover:underline" href="https://eips.ethereum.org/EIPS/eip-8183" target="_blank" rel="noopener noreferrer">ERC-8183 draft<ExternalLink size={12} /></a></li>
          </ul>
        </div>
      </Panel>
    </div>
  )
}

export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>('general')
  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'general', label: 'General' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'network', label: 'Network' },
    { id: 'data', label: 'Local data' },
    { id: 'about', label: 'About' },
  ]
  return (
    <div>
      <PageHeader title="Settings" subtitle="Preferences and the data ArcPilot keeps in this browser." />
      <div className="mb-5"><Tabs<Tab> tabs={tabs} value={tab} onChange={setTab} /></div>
      {tab === 'general' && <General />}
      {tab === 'appearance' && <Appearance />}
      {tab === 'network' && <Network />}
      {tab === 'data' && <LocalData />}
      {tab === 'about' && <About />}
    </div>
  )
}
