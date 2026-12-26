import { createContext, useContext } from 'react'

export type View = 'dashboard' | 'studio' | 'lab' | 'inspector' | 'conformance' | 'evidence' | 'reports' | 'docs'

export const VIEWS: View[] = ['dashboard', 'studio', 'lab', 'inspector', 'conformance', 'evidence', 'reports', 'docs']

export const NavContext = createContext<(v: View) => void>(() => undefined)
export const useNav = () => useContext(NavContext)

export function viewFromUrl(): View {
  const v = new URLSearchParams(window.location.search).get('v') as View | null
  return v && VIEWS.includes(v) ? v : 'dashboard'
}
