import { useCallback, useEffect, useState } from 'react'
import { ConnectKitButton } from 'connectkit'
import { BookOpen, ChevronDown, Download, Layers, Lock, Menu as MenuIcon, Moon, PanelLeftClose, PanelLeftOpen, Search, Settings as SettingsIcon, Sun, UserRound, Wallet, X } from 'lucide-react'
import { toast } from 'sonner'
import { useNetworkStatus } from '@/hooks/useNetworkStatus'
import { NAV_SECTIONS, NavContext, VIEW_META, viewFromUrl, type View } from '@/nav'
import { actions, getState, useStore } from '@/store/store'
import CommandPalette from '@/ui/CommandPalette'
import { ConfirmProvider } from '@/ui/confirm'
import { Menu } from '@/ui/Menu'
import { Dot, Logo, download } from '@/ui/primitives'
import Dashboard from '@/views/Dashboard'
import EvaluatorStudio from '@/views/studio/EvaluatorStudio'
import SimulationLab from '@/views/lab/SimulationLab'
import JobInspector from '@/views/inspector/JobInspector'
import ConformanceTester from '@/views/conformance/ConformanceTester'
import EvidenceExplorer from '@/views/evidence/EvidenceExplorer'
import Reports from '@/views/reports/Reports'
import Docs from '@/views/docs/Docs'
import SettingsPage from '@/views/settings/Settings'
import DeploymentLab from '@/views/deploy/DeploymentLab'
import DeploymentHistory from '@/views/deploy/DeploymentHistory'

function ViewSwitch({ view }: { view: View }) {
  switch (view) {
    case 'dashboard': return <Dashboard />
    case 'studio': return <EvaluatorStudio />
    case 'lab': return <SimulationLab />
    case 'inspector': return <JobInspector />
    case 'conformance': return <ConformanceTester />
    case 'evidence': return <EvidenceExplorer />
    case 'reports': return <Reports />
    case 'docs': return <Docs />
    case 'deploy': return <DeploymentLab />
    case 'deployments': return <DeploymentHistory />
    case 'settings': return <SettingsPage />
  }
}

function NetworkChip() {
  const net = useNetworkStatus()
  const tone = net.isSuccess ? 'success' : net.isError ? 'danger' : 'idle'
  const text = net.isSuccess ? 'Arc Testnet' : net.isError ? 'Arc Testnet unreachable' : 'Arc Testnet'
  return (
    <span className="chip" role="status" title={net.isSuccess ? `Connected, block ${net.data.block.toString()}` : net.isError ? 'The public RPC did not answer' : 'Checking the RPC'}>
      <Dot tone={tone} />
      <span>{text}</span>
      {net.isSuccess && <span className="mono text-subtle hidden xl:inline">#{net.data.block.toString()}</span>}
    </span>
  )
}

function ProfileMenu({ go }: { go: (v: View) => void }) {
  const theme = useStore((s) => s.theme)
  return (
    <ConnectKitButton.Custom>
      {({ show, isConnected, truncatedAddress }) => (
        <Menu
          label="Profile"
          align="right"
          trigger={({ open, toggle }) => (
            <button type="button" className="btn btn-icon rounded-full" aria-label="Profile and preferences" aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
              {isConnected ? <Wallet size={16} /> : <UserRound size={16} />}
            </button>
          )}
        >
          {(close) => (
            <>
              <div className="px-2.5 py-2 border-b border-line mb-1">
                <div className="text-sm font-semibold">{isConnected ? truncatedAddress : 'Local profile'}</div>
                <div className="text-xs text-subtle">{isConnected ? 'Wallet connected (read-only use)' : 'No account. Data stays in this browser.'}</div>
              </div>
              <button role="menuitem" className="menu-item" onClick={() => { close(); show?.() }}><Wallet size={16} />{isConnected ? 'Wallet details' : 'Connect a wallet'}</button>
              <button role="menuitem" className="menu-item" onClick={() => { actions.setTheme(theme === 'dark' ? 'light' : 'dark'); close() }}>{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}{theme === 'dark' ? 'Light theme' : 'Dark theme'}</button>
              <button role="menuitem" className="menu-item" onClick={() => { go('settings'); close() }}><SettingsIcon size={16} />Settings</button>
              <button role="menuitem" className="menu-item" onClick={() => { go('docs'); close() }}><BookOpen size={16} />Documentation</button>
            </>
          )}
        </Menu>
      )}
    </ConnectKitButton.Custom>
  )
}

function WorkspaceMenu({ go }: { go: (v: View) => void }) {
  const name = useStore((s) => s.settings.workspaceName)
  return (
    <Menu
      label="Workspace"
      trigger={({ open, toggle }) => (
        <button type="button" className="chip hover:border-line cursor-pointer max-w-[190px]" aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
          <Layers size={14} className="text-subtle shrink-0" />
          <span className="truncate">{name}</span>
          <ChevronDown size={14} className="text-subtle shrink-0" />
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="px-2.5 py-2 border-b border-line mb-1">
            <div className="text-sm font-semibold truncate">{name}</div>
            <div className="text-xs text-subtle">Saved in this browser only</div>
          </div>
          <button role="menuitem" className="menu-item" onClick={() => { go('settings'); close() }}><SettingsIcon size={16} />Workspace settings</button>
          <button
            role="menuitem"
            className="menu-item"
            onClick={() => {
              download(`arcpilot-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(getState(), null, 2))
              toast.success('Backup downloaded')
              close()
            }}
          >
            <Download size={16} />Download a backup
          </button>
        </>
      )}
    </Menu>
  )
}

export default function App() {
  const [view, setView] = useState<View>(viewFromUrl)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [palette, setPalette] = useState(false)
  const theme = useStore((s) => s.theme)
  const collapsed = useStore((s) => s.settings.sidebarCollapsed)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    document.title = `${VIEW_META[view].label} · ArcPilot`
  }, [view])

  const go = useCallback((v: View) => {
    setView(v)
    setMobileOpen(false)
    const url = new URL(window.location.href)
    url.searchParams.set('v', v)
    window.history.pushState({}, '', url)
    window.scrollTo({ top: 0 })
  }, [])

  useEffect(() => {
    const onPop = () => setView(viewFromUrl())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((p) => !p)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // On phones the drawer is always the full sidebar; the collapsed rail only applies at lg and above.
  const rail = collapsed
  return (
    <ConfirmProvider>
      <NavContext.Provider value={go}>
        <div className="min-h-dvh flex">
          <aside
            className={`${mobileOpen ? 'flex' : 'hidden'} lg:flex fixed lg:sticky top-0 z-40 h-dvh shrink-0 flex-col border-r border-line bg-bg-2 w-[260px] ${rail ? 'lg:w-[68px]' : 'lg:w-[248px]'} transition-[width] duration-150`}
            aria-label="Primary"
          >
            <div className={`flex items-center gap-2.5 h-14 px-4 border-b border-line ${rail ? 'lg:justify-center lg:px-0' : ''}`}>
              <Logo />
              <div className={rail ? 'lg:hidden' : ''}>
                <div className="display font-semibold text-[16px] leading-none">ArcPilot</div>
                <div className="text-[11px] text-subtle mt-1">Build. Test. Verify.</div>
              </div>
              <button type="button" className="btn btn-ghost btn-icon ml-auto lg:hidden" aria-label="Close menu" onClick={() => setMobileOpen(false)}><X size={18} /></button>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-3 grid content-start gap-4" aria-label="Pages">
              {NAV_SECTIONS.map((section) => (
                <div key={section.title} className="grid gap-0.5">
                  <div className={`eyebrow px-2.5 pb-1 ${rail ? 'lg:hidden' : ''}`}>{section.title}</div>
                  {rail && <div className="hidden lg:block h-px bg-[var(--border)] mx-2 mb-1" />}
                  {section.items.map((id) => {
                    const m = VIEW_META[id]
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`nav-item ${rail ? 'lg:justify-center lg:px-0' : ''}`}
                        aria-current={view === id ? 'page' : undefined}
                        aria-label={m.label}
                        title={rail ? m.label : m.hint}
                        onClick={() => go(id)}
                      >
                        <m.icon size={18} className="shrink-0" />
                        <span className={rail ? 'lg:hidden' : ''}>{m.label}</span>
                      </button>
                    )
                  })}
                </div>
              ))}
            </nav>

            <div className="border-t border-line p-3 grid gap-2">
              <div className={`card-inner p-2.5 text-xs ${rail ? 'lg:hidden' : ''}`}>
                <div className="font-semibold text-ink-2 flex items-center gap-2"><Dot tone="info" />Arc Testnet</div>
                <div className="text-subtle mt-0.5 flex items-center gap-1.5"><Lock size={11} />Read-only mode</div>
              </div>
              <p className={`text-[11px] text-subtle leading-relaxed px-1 ${rail ? 'lg:hidden' : ''}`}>
                Independent community project. Not affiliated with, or endorsed by, Arc or Circle. ERC-8183 is a draft standard.
              </p>
              <button
                type="button"
                className="btn btn-ghost btn-sm hidden lg:inline-flex justify-start"
                aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
                title={rail ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={() => actions.setSettings({ sidebarCollapsed: !collapsed })}
              >
                {rail ? <PanelLeftOpen size={16} className="mx-auto" /> : <><PanelLeftClose size={16} />Collapse</>}
              </button>
            </div>
          </aside>
          {mobileOpen && <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 bg-black/55 lg:hidden" onClick={() => setMobileOpen(false)} />}

          <div className="min-w-0 flex-1 flex flex-col">
            <header className="sticky top-0 z-20 flex items-center gap-2 px-4 lg:px-6 h-14 border-b border-line bg-bg/90 backdrop-blur">
              <button type="button" className="btn btn-ghost btn-icon lg:hidden" aria-label="Toggle menu" onClick={() => setMobileOpen((o) => !o)}>
                {mobileOpen ? <X size={20} /> : <MenuIcon size={20} />}
              </button>
              <WorkspaceMenu go={go} />
              <div className="hidden sm:flex items-center gap-2"><NetworkChip /></div>
              <span className="chip hidden md:inline-flex" title="ArcPilot reads the chain with eth_call, eth_getLogs and block reads. It never signs or sends a transaction.">
                <Lock size={13} className="text-subtle" />Read-only
              </span>
              <button
                type="button"
                className="ml-auto lg:ml-4 lg:flex-1 lg:max-w-[420px] lg:mx-auto hidden md:flex items-center gap-2 h-9 px-3 rounded-lg border border-line bg-surface text-sm text-subtle hover:border-[var(--border-strong)]"
                aria-label="Open search and commands"
                onClick={() => setPalette(true)}
              >
                <Search size={14} /><span className="truncate">Search (Ctrl/Cmd + K)</span><span className="kbd ml-auto">⌘K</span>
              </button>
              <button type="button" className="btn btn-ghost btn-icon ml-auto md:hidden" aria-label="Open search and commands" onClick={() => setPalette(true)}><Search size={18} /></button>
              <div className="flex items-center gap-1.5 md:ml-0">
                <button type="button" className="btn btn-ghost btn-icon" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title="Toggle theme" onClick={() => actions.setTheme(theme === 'dark' ? 'light' : 'dark')}>
                  {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
                </button>
                <ProfileMenu go={go} />
              </div>
            </header>
            <main className="flex-1 px-4 lg:px-6 py-6 max-w-[1360px] w-full mx-auto pb-24">
              <ViewSwitch key={view} view={view} />
            </main>
          </div>
        </div>
        <CommandPalette open={palette} onClose={() => setPalette(false)} go={go} />
      </NavContext.Provider>
    </ConfirmProvider>
  )
}
