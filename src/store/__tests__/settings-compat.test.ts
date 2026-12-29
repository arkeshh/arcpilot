// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { getTemplate } from '@/engine/templates'
import { actions, DEFAULT_SETTINGS, getState, sanitize } from '../store'

const cfg = () => ({ ...getTemplate('api-research-report')!.build(), id: 'c1', name: 'Saved before the redesign' })

describe('saved data survives the interface redesign', () => {
  it('loads a workspace saved by the previous version (no settings) and fills the defaults', () => {
    const old = { theme: 'light', configs: [cfg()], versions: {}, customTests: [], customConformance: [], runs: [], baselines: { 'Simulation Lab: all tests': 'run_1' }, evidence: [], inspections: [], activeConfigId: 'c1' }
    const s = sanitize(old)
    expect(s).not.toBeNull()
    expect(s!.settings).toEqual(DEFAULT_SETTINGS)
    expect(s!.theme).toBe('light')
    expect(s!.configs[0].name).toBe('Saved before the redesign')
    expect(s!.baselines['Simulation Lab: all tests']).toBe('run_1')
  })

  it('clamps unusable settings instead of trusting them', () => {
    const s = sanitize({ configs: [cfg()], settings: { workspaceName: '   ', sidebarCollapsed: 'yes', eventLookback: 3 } })
    expect(s!.settings).toEqual(DEFAULT_SETTINGS)
  })

  it('refuses a backup that is not a workspace and leaves the current data alone', () => {
    const before = getState()
    expect(actions.importWorkspace({ nope: true })).toBe(false)
    expect(actions.importWorkspace(null)).toBe(false)
    expect(getState()).toBe(before)
  })

  it('restores a valid backup', () => {
    const backup = { ...getState(), settings: { ...getState().settings, workspaceName: 'From backup' } }
    expect(actions.importWorkspace(JSON.parse(JSON.stringify(backup)))).toBe(true)
    expect(getState().settings.workspaceName).toBe('From backup')
  })
})
