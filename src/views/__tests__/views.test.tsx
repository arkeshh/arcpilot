// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ConformanceTester from '../conformance/ConformanceTester'
import RuleResults from '@/ui/RuleResults'
import Docs from '../docs/Docs'
import SimulationLab from '../lab/SimulationLab'
import EvaluatorStudio from '../studio/EvaluatorStudio'
import SettingsPage from '../settings/Settings'
import CommandPalette from '@/ui/CommandPalette'
import { ConfirmProvider, useConfirm } from '@/ui/confirm'
import { getState } from '@/store/store'

afterEach(() => cleanup())

describe('Scenario Lab', () => {
  it('lists the 12 scenarios as not run, then executes them for real', async () => {
    render(<SimulationLab />)
    expect(screen.getAllByText(/^Not run ·/)).toHaveLength(12)
    fireEvent.click(screen.getByRole('button', { name: /run suite/i }))
    await waitFor(() => expect(screen.queryAllByText(/^Not run ·/)).toHaveLength(0), { timeout: 5000 })
    expect(screen.queryAllByText(/^Failed ·/)).toHaveLength(0)
    expect(screen.getAllByText(/^Passed ·/)).toHaveLength(12)
    // The log is written from the real run.
    await waitFor(() => expect(screen.getByRole('list', { name: 'Execution log' })).toHaveTextContent('Finished: 12 passed, 0 failed'))
  })

  it('shows individual rule results for a selected scenario', async () => {
    render(<SimulationLab />)
    fireEvent.click(screen.getByRole('button', { name: /05 Incorrect SHA-256 hash/ }))
    fireEvent.click(screen.getByRole('button', { name: /run scenario/i }))
    const heading = await screen.findByText('Individual rule results')
    const section = heading.parentElement as HTMLElement
    expect(within(section).getByText('Declared SHA-256 matches deliverable')).toBeInTheDocument()
    expect(within(section).getAllByText('FAIL')).toHaveLength(1)
  })

  it('filters the library', () => {
    render(<SimulationLab />)
    fireEvent.change(screen.getByLabelText('Search scenarios'), { target: { value: 'hash' } })
    expect(screen.getAllByRole('button', { name: /Incorrect SHA-256 hash/ }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /Late submission/ })).toBeNull()
  })
})

describe('Evaluator Studio', () => {
  it('renders the saved sample evaluator with its grouped rules and summary', () => {
    render(<ConfirmProvider><EvaluatorStudio /></ConfirmProvider>)
    expect(screen.getAllByText(/API Research Report/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /saved/i })).toBeDisabled()
    expect(screen.getByRole('region', { name: 'Structure' })).toBeInTheDocument()
    expect(screen.getByText('Configuration summary')).toBeInTheDocument()
    expect(screen.getByText('JSON preview')).toBeInTheDocument()
  })

  it('applies edited JSON only when it validates', () => {
    render(<ConfirmProvider><EvaluatorStudio /></ConfirmProvider>)
    fireEvent.click(screen.getByRole('tab', { name: 'JSON editor' }))
    const box = screen.getByLabelText('Evaluator configuration JSON')
    fireEvent.change(box, { target: { value: '{ not json' } })
    fireEvent.click(screen.getByRole('button', { name: /apply json/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/Not valid JSON/)
  })
})

describe('Conformance Center', () => {
  it('shows the matrix with every status and a computed model row', () => {
    render(<QueryClientProvider client={new QueryClient()}><ConformanceTester /></QueryClientProvider>)
    expect(screen.getByText('Draft standard versus Arc reference behaviour')).toBeInTheDocument()
    for (const label of ['Pass', 'Different', 'Unsupported', 'Not tested', 'Fail']) expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    expect(screen.getByText(/All 210 cases pass under the draft profile/)).toBeInTheDocument()
  })

  it('runs the local model cases and reports every case passing', () => {
    render(<QueryClientProvider client={new QueryClient()}><ConformanceTester /></QueryClientProvider>)
    fireEvent.click(screen.getByRole('tab', { name: /Model cases/ }))
    expect(screen.getByText('Passing')).toBeInTheDocument()
    expect(screen.getByText(/Simulation only/)).toBeInTheDocument()
  })
})

describe('Documentation', () => {
  it('documents the differences between the draft and the reference implementation', () => {
    render(<Docs />)
    fireEvent.click(screen.getByRole('button', { name: 'Contracts' }))
    expect(screen.getByText('fund signature')).toBeInTheDocument()
  })

  it('searches the text of the guides', () => {
    render(<Docs />)
    fireEvent.change(screen.getByLabelText('Search the documentation'), { target: { value: 'catastrophic' } })
    expect(screen.getByText(/guides? mention/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search the documentation'), { target: { value: 'zzzzqq' } })
    expect(screen.getByText(/Nothing in the documentation matches/)).toBeInTheDocument()
  })
})

describe('Command palette', () => {
  it('finds a page by name and opens it from the keyboard', () => {
    const go = vi.fn()
    render(<CommandPalette open onClose={() => undefined} go={go} />)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'conform' } })
    expect(screen.getByRole('option', { name: /Conformance Center/ })).toBeInTheDocument()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(go).toHaveBeenCalledWith('conformance')
  })

  it('finds evaluators, scenarios and documentation topics', () => {
    render(<CommandPalette open onClose={() => undefined} go={() => undefined} />)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'late submission' } })
    expect(screen.getByRole('option', { name: /Late submission/ })).toBeInTheDocument()
    fireEvent.change(input, { target: { value: 'github actions' } })
    expect(screen.getByRole('option', { name: /GitHub Actions/ })).toBeInTheDocument()
  })
})

function ConfirmProbe({ onResult }: { onResult: (v: boolean) => void }) {
  const confirm = useConfirm()
  return <button onClick={() => void confirm({ title: 'Delete it?', destructive: true, confirmLabel: 'Delete' }).then(onResult)}>ask</button>
}

describe('Confirm dialog', () => {
  it('resolves false on Cancel and true on confirm, and focuses the safe choice for destructive actions', async () => {
    const results: boolean[] = []
    render(<ConfirmProvider><ConfirmProbe onResult={(v) => results.push(v)} /></ConfirmProvider>)
    fireEvent.click(screen.getByText('ask'))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(results).toEqual([false]))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    fireEvent.click(screen.getByText('ask'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(results).toEqual([false, true]))
  })
})

describe('Settings', () => {
  it('shows what is stored and lets the workspace be renamed', () => {
    render(<ConfirmProvider><SettingsPage /></ConfirmProvider>)
    fireEvent.change(screen.getByLabelText(/Workspace name/), { target: { value: 'My bench' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(getState().settings.workspaceName).toBe('My bench')
    fireEvent.click(screen.getByRole('tab', { name: 'Local data' }))
    expect(screen.getByText('Evaluator configurations')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete evidence bundles' })).toBeDisabled()
  })
})

describe('untrusted text is rendered as text', () => {
  it('does not interpret markup in rule results (deliverable-derived strings)', () => {
    const evil = '<img src=x onerror="alert(1)"><script>alert(2)</script>'
    const { container } = render(
      <RuleResults checks={[{ ruleId: 'r', type: 'expected_value', version: 1, config: {}, label: evil, expected: evil, actual: evil, result: 'fail', explanation: evil }]} />,
    )
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('script')).toBeNull()
    expect(container.textContent).toContain('<img src=x')
  })
})
