import { useCallback, useEffect, useState } from 'react'
import { ConnectKitButton } from 'connectkit'
import { BookOpen, FileSearch, FlaskConical, GitBranch, LayoutDashboard, Menu, Moon, PencilRuler, ScanSearch, Sun, X, BarChart3, type LucideIcon } from 'lucide-react'
import { NavContext, viewFromUrl, type View } from '@/nav'
import { actions, useStore } from '@/store/store'
import { Logo } from '@/ui/primitives'
import Dashboard from '@/views/Dashboard'
import EvaluatorStudio from '@/views/studio/EvaluatorStudio'
import SimulationLab from '@/views/lab/SimulationLab'
import JobInspector from '@/views/inspector/JobInspector'
import ConformanceTester from '@/views/conformance/ConformanceTester'
import EvidenceExplorer from '@/views/evidence/EvidenceExplorer'
import Reports from '@/views/reports/Reports'
import Docs from '@/views/docs/Docs'

const NAV: Array<{ id: View; label: string; icon: LucideIcon }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'studio', label: 'Evaluator Studio', icon: PencilRuler },
  { id: 'lab', label: 'Simulation Lab', icon: FlaskConical },
  { id: 'inspector', label: 'Job Inspector', icon: ScanSearch },
  { id: 'conformance', label: 'Conformance', icon: GitBranch },
  { id: 'evidence', label: 'Evidence', icon: FileSearch },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'docs', label: 'Docs', icon: BookOpen },
]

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
  }
}

export default function App() {
  const [view, setView] = useState<View>(viewFromUrl)
  const [open, setOpen] = useState(false)
  const theme = useStore((s) => s.theme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  const go = useCallback((v: View) => {
    setView(v)
    setOpen(false)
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

  return (
    <NavContext.Provider value={go}>
      <div className="min-h-dvh lg:grid lg:grid-cols-[250px_1fr]">
        <aside
          className={`${open ? 'flex' : 'hidden'} lg:flex fixed lg:sticky top-0 z-40 h-dvh w-[250px] flex-col gap-1 p-4 border-r border-line bg-bg-2`}
          aria-label="Primary"
        >
          <div className="flex items-center gap-2.5 px-2 py-3 mb-2">
            <Logo />
            <div>
              <div className="display font-semibold text-lg leading-none">ArcPilot</div>
              <div className="text-[11px] text-subtle mt-1">Build. Test. Verify.</div>
            </div>
          </div>
          <nav className="flex flex-col gap-0.5">
            {NAV.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => go(id)}
                aria-current={view === id ? 'page' : undefined}
                className={`flex items-center gap-3 px-3 min-h-[44px] rounded-xl text-sm font-medium text-left transition-colors ${
                  view === id ? 'bg-surface-strong text-ink border border-line' : 'text-muted hover:bg-surface hover:text-ink border border-transparent'
                }`}
              >
                <Icon size={18} />
                {label}
              </button>
            ))}
          </nav>
          <div className="mt-auto text-[11px] text-subtle leading-relaxed px-2 pb-2">
            Independent community-built project. Not affiliated with, or endorsed by, Arc or Circle. ERC-8183 is a draft standard.
          </div>
        </aside>
        {open && <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setOpen(false)} />}

        <div className="min-w-0 flex flex-col">
          <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 lg:px-8 h-16 border-b border-line bg-bg/85 backdrop-blur">
            <button type="button" className="btn btn-ghost lg:hidden !px-2" aria-label="Toggle menu" onClick={() => setOpen((o) => !o)}>
              {open ? <X size={20} /> : <Menu size={20} />}
            </button>
            <div className="hidden lg:block text-sm text-subtle">Read-only chain access. ArcPilot never sends transactions.</div>
            <div className="flex items-center gap-2">
              <button type="button" className="btn btn-ghost !px-2.5" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={() => actions.setTheme(theme === 'dark' ? 'light' : 'dark')}>
                {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              </button>
              <ConnectKitButton />
            </div>
          </header>
          <main className="flex-1 px-4 lg:px-8 py-8 max-w-[1280px] w-full mx-auto pb-24">
            <ViewSwitch view={view} />
          </main>
        </div>
      </div>
    </NavContext.Provider>
  )
}
