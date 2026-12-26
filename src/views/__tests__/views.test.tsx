// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import ConformanceTester from '../conformance/ConformanceTester'
import RuleResults from '@/ui/RuleResults'
import Docs from '../docs/Docs'
import SimulationLab from '../lab/SimulationLab'
import EvaluatorStudio from '../studio/EvaluatorStudio'

afterEach(() => cleanup())

describe('Simulation Lab', () => {
  it('lists the 12 scenarios as not run, then executes them for real', async () => {
    render(<SimulationLab />)
    expect(screen.getAllByText('NOT RUN')).toHaveLength(12)
    fireEvent.click(screen.getByRole('button', { name: /run all/i }))
    await waitFor(() => expect(screen.queryAllByText('NOT RUN')).toHaveLength(0), { timeout: 5000 })
    expect(screen.queryAllByText('FAIL')).toHaveLength(0)
    expect(screen.getAllByText('PASS').length).toBeGreaterThanOrEqual(12)
  })

  it('shows individual rule results for a selected test', async () => {
    render(<SimulationLab />)
    fireEvent.click(screen.getByRole('button', { name: '05 Incorrect SHA-256 hash' }))
    fireEvent.click(screen.getByRole('button', { name: /^run$/i }))
    const heading = await screen.findByText('Individual rule results')
    const section = heading.parentElement as HTMLElement
    expect(within(section).getByText('Declared SHA-256 matches deliverable')).toBeInTheDocument()
    expect(within(section).getAllByText('FAIL')).toHaveLength(1)
  })
})

describe('Evaluator Studio', () => {
  it('renders the saved sample evaluator with its rules', () => {
    render(<EvaluatorStudio />)
    expect(screen.getAllByText(/API Research Report/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /saved/i })).toBeDisabled()
  })
})

describe('Conformance tester', () => {
  it('runs the local matrix and reports every case passing', () => {
    render(<ConformanceTester />)
    expect(screen.getByText('Passing')).toBeInTheDocument()
    expect(screen.getByText(/Simulation only/)).toBeInTheDocument()
  })
})

describe('Docs', () => {
  it('documents the differences between the draft and the reference implementation', () => {
    render(<Docs />)
    fireEvent.click(screen.getByRole('tab', { name: 'Known gaps' }))
    expect(screen.getByText('fund signature')).toBeInTheDocument()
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
