// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { getTemplate, runTestCase } from '@/engine'
import { BUILTIN_SCENARIOS } from '@/engine/scenarios'
import { ConfirmProvider } from '@/ui/confirm'
import { ConnectKitProvider } from 'connectkit'
import { WagmiProvider } from 'wagmi'
import { config as wagmiConfig } from '@/config'
import { actions, getState, sanitize } from '@/store/store'
import { loadDemoWorkspace } from '@/store/demo'
import DeploymentHistory from '../deploy/DeploymentHistory'
import { ARTIFACT, BYTECODE_KECCAK, artifactSelfChecks } from '../deploy/shared'
import CompareTab from '../studio/CompareTab'
import CoverageTab from '../studio/CoverageTab'
import FailureDebugger from '../lab/FailureDebugger'
import RegistryTab from '../studio/RegistryTab'
import DeploymentLab from '../deploy/DeploymentLab'

// ConnectKit measures its button with ResizeObserver, which jsdom does not provide.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

afterEach(() => cleanup())
const wrap = (ui: React.ReactNode) => <QueryClientProvider client={new QueryClient()}><ConfirmProvider>{ui}</ConfirmProvider></QueryClientProvider>
const ADDR = '0x1111111111111111111111111111111111111111'
const TX = `0x${'ab'.repeat(32)}`
const base = { chainId: 5042002, contract: 'ArcPilotEvaluatorRegistry' as const, origin: 'deployed-here' as const, gasUsed: '1', blockNumber: '5', deployer: ADDR, bytecodeKeccak: BYTECODE_KECCAK, solc: '0.8.28' }

describe('deployment records', () => {
  it('will not record a confirmed deployment without an address or a malformed hash', () => {
    expect(() => actions.addDeployment({ ...base, status: 'confirmed', address: null, txHash: TX })).toThrow(/without a valid address/)
    expect(() => actions.addDeployment({ ...base, status: 'confirmed', address: '0x123', txHash: TX })).toThrow()
    expect(() => actions.addDeployment({ ...base, status: 'confirmed', address: ADDR, txHash: '0xnothex' })).toThrow()
  })
  it('keeps a failed deployment with no address, and a confirmed one', () => {
    const before = getState().deployments.length
    actions.addDeployment({ ...base, status: 'failed', address: null, txHash: TX })
    actions.addDeployment({ ...base, status: 'confirmed', address: ADDR, txHash: TX })
    expect(getState().deployments.length).toBe(before + 2)
  })
  it('drops malformed records from a backup instead of trusting them', () => {
    const good = { ...getState() }
    const bad = { ...good, deployments: [{ id: 'x', status: 'confirmed', address: null }, ...good.deployments], registrations: [{ nonsense: true }] }
    const clean = sanitize(bad)
    expect(clean?.deployments.every((d) => d.status === 'failed' || d.address !== null)).toBe(true)
    expect(clean?.registrations).toEqual([])
  })
  it('records a registration only with valid addresses and hashes', () => {
    const rec = { action: 'publish' as const, status: 'confirmed' as const, chainId: 5042002, registry: ADDR, owner: ADDR, evaluatorId: TX, configId: 'c', configVersion: 1, configHash: TX, registryVersion: 1, txHash: TX, blockNumber: '1' }
    expect(() => actions.addRegistration({ ...rec, configHash: '0x12' })).toThrow()
    expect(actions.addRegistration(rec).txHash).toBe(TX)
  })
})

describe('artifact validation', () => {
  it('passes every design check for the bundled registry build', () => {
    const checks = artifactSelfChecks()
    expect(checks.filter((c) => c.status !== 'pass')).toEqual([])
    expect(checks.length).toBeGreaterThanOrEqual(8)
  })
  it('would catch a payable function or an admin function being added', () => {
    const original = ARTIFACT.abi
    const mutable = ARTIFACT as unknown as { abi: unknown[] }
    mutable.abi = [...original, { type: 'function', name: 'setOwner', stateMutability: 'nonpayable' }, { type: 'receive', stateMutability: 'payable' }]
    try {
      const failed = artifactSelfChecks().filter((c) => c.status === 'fail').map((c) => c.id)
      expect(failed).toEqual(expect.arrayContaining(['abi-functions', 'no-value-or-constructor', 'no-admin']))
    } finally { mutable.abi = [...original] }
  })
})

describe('Deployment History', () => {
  it('shows recorded deployments, refuses a bad address, and never adds one without a passing check', async () => {
    render(wrap(<DeploymentHistory />))
    expect(screen.getByText('Confirmed')).toBeInTheDocument()
    expect(screen.getByText(/none \(reverted\)/)).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('0x…'), { target: { value: 'not an address' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify and track' }))
    await new Promise((r) => setTimeout(r, 50))
    expect(getState().deployments.filter((d) => d.origin === 'tracked')).toHaveLength(0)
  })
})

describe('Demo workspace', () => {
  it('adds a real run, a baseline and an evidence bundle, and deletes nothing', async () => {
    const before = getState()
    const d = await loadDemoWorkspace()
    const after = getState()
    expect(d.total).toBe(12 + before.customTests.length)
    expect(d.passed).toBe(d.total)
    expect(after.runs.length).toBe(before.runs.length + 1)
    expect(after.baselines['Simulation Lab: all tests']).toBe(after.runs[0].id)
    expect(after.evidence[0].origin).toBe('sample')
    expect(after.configs.length).toBeGreaterThanOrEqual(before.configs.length)
  })
})

describe('Evaluator coverage and comparison', () => {
  it('reports which rule types are tested both ways', async () => {
    const sample = getState().configs[0]
    render(wrap(<CoverageTab draft={sample} />))
    expect(await screen.findByText('Rule types used')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText('Tested both ways').length).toBeGreaterThan(0))
    expect(screen.getAllByText('Not used').length).toBeGreaterThan(0)
  })
  it('compares two evaluators and shows where they disagree', async () => {
    const sample = getState().configs[0]
    const weaker = { ...structuredClone(sample), rules: sample.rules.filter((r) => r.id !== 'r_hash') }
    render(wrap(<CompareTab draft={weaker} saved={sample} />))
    fireEvent.click(screen.getByRole('button', { name: /run every scenario on both/i }))
    await screen.findByText('Outcome per scenario')
    expect(screen.getByText(/05 Incorrect SHA-256 hash/)).toBeInTheDocument()
    expect(screen.getByText('added')).toBeInTheDocument() // B (the saved evaluator) has the hash rule that A (the draft) lacks
  })
})

describe('Failure debugger', () => {
  it('names the rule that contradicts the scenario and what to change, from the real result', async () => {
    const config = getTemplate('api-research-report')!.build()
    const t = { ...BUILTIN_SCENARIOS[4], expected: { ...BUILTIN_SCENARIOS[4].expected, failedRules: ['r_fields'] } } // wrong expectation on purpose
    const result = await runTestCase(t, config)
    expect(result.status).toBe('FAIL')
    render(<FailureDebugger test={t} result={result} config={config} />)
    expect(screen.getByText('Failure debugger')).toBeInTheDocument()
    expect(screen.getByText(/Rules that failed but the scenario did not expect to fail/)).toBeInTheDocument()
    expect(screen.getByText(/Rules the scenario expected to fail but that passed/)).toBeInTheDocument()
    expect(screen.getByText(/The rule says: The SHA-256 the provider declared/)).toBeInTheDocument()
  })
  it('renders nothing for a passing scenario', async () => {
    const config = getTemplate('api-research-report')!.build()
    const result = await runTestCase(BUILTIN_SCENARIOS[0], config)
    const { container } = render(<FailureDebugger test={BUILTIN_SCENARIOS[0]} result={result} config={config} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('wallet-facing pages render without a wallet (and without a render loop)', () => {
  const withWagmi = (ui: React.ReactNode) => <QueryClientProvider client={new QueryClient()}><WagmiProvider config={wagmiConfig}><ConnectKitProvider><ConfirmProvider>{ui}</ConfirmProvider></ConnectKitProvider></WagmiProvider></QueryClientProvider>

  it('the Registry tab shows the canonical hash and keeps Register disabled until a wallet is connected', async () => {
    const sample = getState().configs[0]
    render(withWagmi(<RegistryTab saved={sample} dirty={false} />))
    expect((await screen.findAllByText('arcpilot-canon/1')).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Register this version' })).toBeDisabled()
  })

  it('the Deployment Lab refuses to deploy without a wallet and says why', () => {
    render(withWagmi(<DeploymentLab />))
    expect(screen.getByRole('button', { name: /review and deploy/i })).toBeDisabled()
    expect(screen.getByText('Connect a wallet.')).toBeInTheDocument()
    expect(screen.getByText('Testnet only, never automatic')).toBeInTheDocument()
  })
})
