import { createContext, useContext, useEffect, useRef } from 'react'
import { BookOpen, FlaskConical, History, LayoutDashboard, ListChecks, PencilRuler, Rocket, ScanSearch, ScrollText, Settings, Vault, type LucideIcon } from 'lucide-react'

export type View = 'dashboard' | 'studio' | 'lab' | 'inspector' | 'conformance' | 'evidence' | 'reports' | 'deploy' | 'deployments' | 'docs' | 'settings'

export const VIEWS: View[] = ['dashboard', 'studio', 'lab', 'inspector', 'conformance', 'evidence', 'reports', 'deploy', 'deployments', 'docs', 'settings']

export interface ViewMeta {
  id: View
  label: string
  icon: LucideIcon
  hint: string
}

/** One place for page names so the sidebar, the command palette and the page titles never disagree. */
export const VIEW_META: Record<View, ViewMeta> = {
  dashboard: { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, hint: 'Workspace health and recent activity' },
  studio: { id: 'studio', label: 'Evaluator Studio', icon: PencilRuler, hint: 'Build and version evaluator rules' },
  lab: { id: 'lab', label: 'Scenario Lab', icon: FlaskConical, hint: 'Run and inspect job scenarios' },
  inspector: { id: 'inspector', label: 'Contract Inspector', icon: ScanSearch, hint: 'Read a job from a contract' },
  conformance: { id: 'conformance', label: 'Conformance Center', icon: ListChecks, hint: 'Draft standard versus the Arc reference contract' },
  evidence: { id: 'evidence', label: 'Evidence Vault', icon: Vault, hint: 'Verify, sign and compare evidence bundles' },
  reports: { id: 'reports', label: 'Regression History', icon: History, hint: 'Past runs, baselines and regressions' },
  deploy: { id: 'deploy', label: 'Contract Deployment Lab', icon: Rocket, hint: 'Deploy the evaluator registry to Arc Testnet from your wallet' },
  deployments: { id: 'deployments', label: 'Deployment History', icon: ScrollText, hint: 'Registry deployments and onchain registrations' },
  docs: { id: 'docs', label: 'Documentation', icon: BookOpen, hint: 'Guides, CLI and known gaps' },
  settings: { id: 'settings', label: 'Settings', icon: Settings, hint: 'Preferences and local data' },
}

export const NAV_SECTIONS: Array<{ title: string; items: View[] }> = [
  { title: 'Workspace', items: ['dashboard', 'studio', 'lab', 'inspector'] },
  { title: 'Verification', items: ['conformance', 'evidence', 'reports'] },
  { title: 'Deployment', items: ['deploy', 'deployments'] },
  { title: 'Resources', items: ['docs', 'settings'] },
]

export const NavContext = createContext<(v: View) => void>(() => undefined)
export const useNav = () => useContext(NavContext)

export function viewFromUrl(): View {
  const v = new URLSearchParams(window.location.search).get('v') as View | null
  return v && VIEWS.includes(v) ? v : 'dashboard'
}

/**
 * One-shot hand-off between the command palette (or a quick action) and a page: "open this page with that item selected".
 * The page reads and clears it on mount, so a later visit starts normally.
 */
const pending = new Map<View, string>()
export const setPending = (v: View, id: string) => void pending.set(v, id)
export const takePending = (v: View): string | undefined => {
  const id = pending.get(v)
  pending.delete(v)
  return id
}

/**
 * Applies a hand-off from the palette once, when the page mounts. The ref guard keeps React StrictMode's second effect run from
 * finding the value already taken and, equally, from applying it twice.
 */
export function usePending(view: View, apply: (id: string) => void) {
  const done = useRef(false)
  const applyRef = useRef(apply)
  useEffect(() => {
    applyRef.current = apply
  })
  useEffect(() => {
    if (done.current) return
    done.current = true
    const id = takePending(view)
    if (id) applyRef.current(id)
  }, [view])
}
