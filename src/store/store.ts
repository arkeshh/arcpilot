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

/**
 * A registry contract ArcPilot knows about. `deployed-here` means the Deployment Lab sent the transaction and a confirmed
 * receipt named the address; `tracked` means you pasted an address and its code passed the verification. A reverted
 * deployment is kept with status `failed` and no address, so the history never hides a failure.
 */
export interface DeploymentRecord {
  id: string
  at: string
  chainId: number
  contract: 'ArcPilotEvaluatorRegistry'
  origin: 'deployed-here' | 'tracked'
  status: 'confirmed' | 'failed'
  address: string | null
  txHash: string | null
  blockNumber: string | null
  deployer: string | null
  gasUsed: string | null
  /** keccak256 of the creation bytecode that was sent, so the history says exactly which build it was. */
  bytecodeKeccak: string
  solc: string
  verdict?: string
  verifiedAt?: string
  note?: string
}

/** A publish or deprecate transaction sent from Evaluator Studio, recorded only from a confirmed receipt. */
export interface RegistrationRecord {
  id: string
  at: string
  action: 'publish' | 'deprecate'
  status: 'confirmed' | 'failed'
  chainId: number
  registry: string
  owner: string
  evaluatorId: string
  configId: string
  configVersion: number
  configHash: string
  registryVersion: number | null
  txHash: string
  blockNumber: string | null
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
  deployments: DeploymentRecord[]
  registrations: RegistrationRecord[]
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
    deployments: [],
    registrations: [],
    activeConfigId: cfg.id,
  }
}

const isArr = (v: unknown): v is unknown[] => Array.isArray(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Accept saved state only when every top-level field has the right shape; anything else falls back to the seed. */
const ADDR = /^0x[0-9a-fA-F]{40}$/
const HASH32 = /^0x[0-9a-fA-F]{64}$/
const str = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length <= max
const addrOrNull = (v: unknown) => v === null || (typeof v === 'string' && ADDR.test(v))
const hashOrNull = (v: unknown) => v === null || (typeof v === 'string' && HASH32.test(v))

function isDeployment(v: unknown): v is DeploymentRecord {
  return (
    isObj(v) && str(v.id, 80) && str(v.at, 40) && typeof v.chainId === 'number' && v.contract === 'ArcPilotEvaluatorRegistry' &&
    (v.origin === 'deployed-here' || v.origin === 'tracked') && (v.status === 'confirmed' || v.status === 'failed') &&
    addrOrNull(v.address) && hashOrNull(v.txHash) && (v.blockNumber === null || str(v.blockNumber, 30)) && addrOrNull(v.deployer) &&
    (v.gasUsed === null || str(v.gasUsed, 30)) && str(v.bytecodeKeccak, 70) && str(v.solc, 30) &&
    // a confirmed record must name a contract address: the history never claims a deployment it cannot point to
    (v.status === 'failed' || v.address !== null)
  )
}

function isRegistration(v: unknown): v is RegistrationRecord {
  return (
    isObj(v) && str(v.id, 80) && str(v.at, 40) && (v.action === 'publish' || v.action === 'deprecate') && (v.status === 'confirmed' || v.status === 'failed') &&
    typeof v.chainId === 'number' && typeof v.registry === 'string' && ADDR.test(v.registry) && typeof v.owner === 'string' && ADDR.test(v.owner) &&
    typeof v.evaluatorId === 'string' && HASH32.test(v.evaluatorId) && str(v.configId, 80) && typeof v.configVersion === 'number' &&
    typeof v.configHash === 'string' && HASH32.test(v.configHash) && (v.registryVersion === null || typeof v.registryVersion === 'number') &&
    typeof v.txHash === 'string' && HASH32.test(v.txHash) && (v.blockNumber === null || str(v.blockNumber, 30))
  )
}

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
    deployments: isArr(raw.deployments) ? raw.deployments.filter(isDeployment) : [],
    registrations: isArr(raw.registrations) ? raw.registrations.filter(isRegistration) : [],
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
  addDeployment(rec: Omit<DeploymentRecord, 'id' | 'at'>) {
    const full = { ...rec, id: newId('dep'), at: new Date().toISOString() }
    if (!isDeployment(full)) throw new Error('Refusing to record a deployment without a valid address and hashes')
    commit({ ...state, deployments: cap([full, ...state.deployments], 100) })
    return full
  },
  updateDeployment(id: string, patch: Partial<Pick<DeploymentRecord, 'verdict' | 'verifiedAt' | 'note'>>) {
    commit({ ...state, deployments: state.deployments.map((d) => (d.id === id ? { ...d, ...patch } : d)) })
  },
  removeDeployment(id: string) {
    commit({ ...state, deployments: state.deployments.filter((d) => d.id !== id) })
  },
  addRegistration(rec: Omit<RegistrationRecord, 'id' | 'at'>) {
    const full = { ...rec, id: newId('reg'), at: new Date().toISOString() }
    if (!isRegistration(full)) throw new Error('Refusing to record a registration with invalid addresses or hashes')
    commit({ ...state, registrations: cap([full, ...state.registrations], 200) })
    return full
  },
  clearDeployments() {
    commit({ ...state, deployments: [], registrations: [] })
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
