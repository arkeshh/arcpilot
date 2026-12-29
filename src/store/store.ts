import { useSyncExternalStore } from 'react'
import { hashConfig } from '@/engine/evaluator'
import { canonicalize, newId } from '@/engine/hash'
import { getTemplate } from '@/engine/templates'
import type { ConformanceCase } from '@/engine/conformance'
import type { EvaluatorConfig, SuiteRun, TestCase } from '@/engine/types'

/** Local persistence (localStorage). Everything stays in the user's browser: there is no backend. */
const KEY = 'arcpilot:v1'
export const SAMPLE_CONFIG_ID = 'sample-api-research-report'

export interface ConfigVersionRecord {
  version: number
  savedAt: string
  hash: string
  config: EvaluatorConfig
}

export interface StoredEvidence {
  id: string
  label: string
  savedAt: string
  /** 'sample' for simulated data, 'import' for files, 'onchain' when tied to a real chain job. */
  origin: 'sample' | 'import' | 'onchain'
  bundle: unknown
}

export interface InspectionRecord {
  id: string
  at: string
  chainId: number
  contract: string
  jobId: string
  state: string
  client: string
  provider: string
  evaluator: string
}

export interface Settings {
  workspaceName: string
  sidebarCollapsed: boolean
  /** Blocks scanned for events when a job is inspected. */
  eventLookback: number
  /** Optional https URL used instead of the registry RPC for Arc Testnet. Empty means use the registry default. */
  arcTestnetRpc: string
}

export const DEFAULT_SETTINGS: Settings = { workspaceName: 'Local workspace', sidebarCollapsed: false, eventLookback: 50_000, arcTestnetRpc: '' }

/** Accepts https URLs, and http only for localhost, so a custom RPC cannot silently downgrade to plain text over the network. */
export function isAcceptableRpcUrl(v: string): boolean {
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))
  } catch {
    return false
  }
}

export interface AppState {
  settings: Settings
  theme: 'dark' | 'light'
  configs: EvaluatorConfig[]
  versions: Record<string, ConfigVersionRecord[]>
  customTests: TestCase[]
  customConformance: ConformanceCase[]
  runs: SuiteRun[]
  baselines: Record<string, string>
  evidence: StoredEvidence[]
  inspections: InspectionRecord[]
  activeConfigId: string
}

function seed(): AppState {
  const now = new Date().toISOString()
  const cfg = { ...getTemplate('api-research-report')!.build(now), id: SAMPLE_CONFIG_ID, name: 'API Research Report (sample)' }
  return {
    settings: { ...DEFAULT_SETTINGS },
    theme: 'dark',
    configs: [cfg],
    versions: { [cfg.id]: [{ version: 1, savedAt: now, hash: '', config: cfg }] },
    customTests: [],
    customConformance: [],
    runs: [],
    baselines: {},
    evidence: [],
    inspections: [],
    activeConfigId: cfg.id,
  }
}

const isArr = (v: unknown): v is unknown[] => Array.isArray(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Accept saved state only when every top-level field has the right shape; anything else falls back to the seed. */
export function sanitize(raw: unknown): AppState | null {
  if (!isObj(raw) || !isArr(raw.configs) || raw.configs.length === 0) return null
  const base = seed()
  const configs = raw.configs.filter((c): c is EvaluatorConfig => isObj(c) && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.version === 'number' && isArr(c.rules))
  if (configs.length === 0) return null
  const activeId = typeof raw.activeConfigId === 'string' && configs.some((c) => c.id === raw.activeConfigId) ? raw.activeConfigId : configs[0].id
  const rs = isObj(raw.settings) ? raw.settings : {}
  return {
    settings: {
      workspaceName: typeof rs.workspaceName === 'string' && rs.workspaceName.trim() ? rs.workspaceName.trim().slice(0, 60) : DEFAULT_SETTINGS.workspaceName,
      sidebarCollapsed: rs.sidebarCollapsed === true,
      eventLookback: typeof rs.eventLookback === 'number' && rs.eventLookback >= 1000 && rs.eventLookback <= 5_000_000 ? Math.floor(rs.eventLookback) : DEFAULT_SETTINGS.eventLookback,
      arcTestnetRpc: typeof rs.arcTestnetRpc === 'string' && rs.arcTestnetRpc.length <= 300 && isAcceptableRpcUrl(rs.arcTestnetRpc) ? rs.arcTestnetRpc : '',
    },
    theme: raw.theme === 'light' ? 'light' : 'dark',
    configs,
    versions: isObj(raw.versions) ? (raw.versions as AppState['versions']) : base.versions,
    customTests: isArr(raw.customTests) ? (raw.customTests as AppState['customTests']) : [],
    customConformance: isArr(raw.customConformance) ? (raw.customConformance as AppState['customConformance']) : [],
    runs: isArr(raw.runs) ? (raw.runs as AppState['runs']) : [],
    baselines: isObj(raw.baselines) ? (raw.baselines as AppState['baselines']) : {},
    evidence: isArr(raw.evidence) ? (raw.evidence as AppState['evidence']) : [],
    inspections: isArr(raw.inspections) ? (raw.inspections as AppState['inspections']) : [],
    activeConfigId: activeId,
  }
}

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return sanitize(JSON.parse(raw)) ?? seed()
  } catch {
    /* corrupted storage: fall through to the seed */
  }
  return seed()
}

let state: AppState = load()
const listeners = new Set<() => void>()

function commit(next: AppState) {
  state = next
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* storage may be full or unavailable; state stays in memory */
  }
  listeners.forEach((l) => l())
}

export function getState(): AppState {
  return state
}

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => selector(state),
  )
}

const cap = <T,>(arr: T[], n: number) => arr.slice(0, n)

export const actions = {
  setTheme(theme: AppState['theme']) {
    commit({ ...state, theme })
  },
  setActiveConfig(id: string) {
    commit({ ...state, activeConfigId: id })
  },
  /** Saves a configuration. The version is bumped (and a snapshot kept) whenever the behaviour changed. */
  async saveConfig(draft: EvaluatorConfig): Promise<EvaluatorConfig> {
    const existing = state.configs.find((c) => c.id === draft.id)
    const now = new Date().toISOString()
    let saved = { ...draft, updatedAt: now }
    if (existing) {
      const changed = canonicalize({ r: existing.rules, n: existing.name, d: existing.description }) !== canonicalize({ r: draft.rules, n: draft.name, d: draft.description })
      if (!changed) return existing
      saved = { ...saved, version: existing.version + 1 }
    }
    const rec: ConfigVersionRecord = { version: saved.version, savedAt: now, hash: await hashConfig(saved), config: saved }
    commit({
      ...state,
      configs: existing ? state.configs.map((c) => (c.id === saved.id ? saved : c)) : [...state.configs, saved],
      versions: { ...state.versions, [saved.id]: [...(state.versions[saved.id] ?? []), rec] },
      activeConfigId: saved.id,
    })
    return saved
  },
  deleteConfig(id: string) {
    if (state.configs.length <= 1) return
    const configs = state.configs.filter((c) => c.id !== id)
    const { [id]: _removed, ...versions } = state.versions
    commit({ ...state, configs, versions, activeConfigId: state.activeConfigId === id ? configs[0].id : state.activeConfigId })
  },
  async duplicateConfig(id: string): Promise<EvaluatorConfig | undefined> {
    const src = state.configs.find((c) => c.id === id)
    if (!src) return undefined
    const now = new Date().toISOString()
    return actions.saveConfig({ ...structuredClone(src), id: newId('cfg'), name: `${src.name} (copy)`, version: 1, createdAt: now, updatedAt: now })
  },
  saveTest(t: TestCase) {
    const exists = state.customTests.some((x) => x.id === t.id)
    commit({ ...state, customTests: exists ? state.customTests.map((x) => (x.id === t.id ? t : x)) : [...state.customTests, t] })
  },
  deleteTest(id: string) {
    commit({ ...state, customTests: state.customTests.filter((t) => t.id !== id) })
  },
  saveConformance(c: ConformanceCase) {
    const exists = state.customConformance.some((x) => x.id === c.id)
    commit({ ...state, customConformance: exists ? state.customConformance.map((x) => (x.id === c.id ? c : x)) : [...state.customConformance, c] })
  },
  deleteConformance(id: string) {
    commit({ ...state, customConformance: state.customConformance.filter((c) => c.id !== id) })
  },
  addRun(run: SuiteRun) {
    commit({ ...state, runs: cap([run, ...state.runs], 50) })
  },
  setBaseline(suiteKey: string, runId: string) {
    commit({ ...state, baselines: { ...state.baselines, [suiteKey]: runId } })
  },
  clearRuns() {
    commit({ ...state, runs: [], baselines: {} })
  },
  addEvidence(label: string, bundle: unknown, origin: StoredEvidence['origin']) {
    const rec: StoredEvidence = { id: newId('ev'), label, savedAt: new Date().toISOString(), origin, bundle }
    commit({ ...state, evidence: cap([rec, ...state.evidence], 100) })
    return rec
  },
  replaceEvidenceBundle(id: string, bundle: unknown) {
    commit({ ...state, evidence: state.evidence.map((e) => (e.id === id ? { ...e, bundle } : e)) })
  },
  deleteEvidence(id: string) {
    commit({ ...state, evidence: state.evidence.filter((e) => e.id !== id) })
  },
  addInspection(rec: Omit<InspectionRecord, 'id' | 'at'>) {
    commit({ ...state, inspections: cap([{ ...rec, id: newId('insp'), at: new Date().toISOString() }, ...state.inspections], 30) })
  },
  setSettings(patch: Partial<Settings>) {
    commit({ ...state, settings: sanitizeSettings({ ...state.settings, ...patch }) })
  },
  /** Replaces the whole workspace with a validated backup. Returns false (and changes nothing) when the backup is not valid. */
  importWorkspace(raw: unknown): boolean {
    const next = sanitize(raw)
    if (!next) return false
    commit(next)
    return true
  },
  clearEvidence() {
    commit({ ...state, evidence: [] })
  },
  clearInspections() {
    commit({ ...state, inspections: [] })
  },
  clearCustomTests() {
    commit({ ...state, customTests: [], customConformance: [] })
  },
  resetAll() {
    commit(seed())
  },
}

function sanitizeSettings(s: Settings): Settings {
  return sanitize({ ...seed(), settings: s })?.settings ?? { ...DEFAULT_SETTINGS }
}
