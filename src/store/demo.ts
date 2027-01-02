import { buildEvidence } from '@/engine/evidence'
import { BUILTIN_SCENARIOS } from '@/engine/scenarios'
import { runSuite } from '@/engine/simulate'
import { getTemplate } from '@/engine/templates'
import { SAMPLE_CONFIG_ID, actions, getState } from './store'

export interface DemoSummary { restoredSample: boolean; passed: number; total: number }

/**
 * Fills the workspace with a working, clearly labelled SAMPLE example: the sample evaluator (restored if you deleted it),
 * one real run of the standard scenarios with that run set as the baseline, and one evidence bundle generated from a real evaluation.
 * Nothing is deleted or overwritten, and nothing here touches a blockchain.
 */
export async function loadDemoWorkspace(): Promise<DemoSummary> {
  let restoredSample = false
  if (!getState().configs.some((c) => c.id === SAMPLE_CONFIG_ID)) {
    const now = new Date().toISOString()
    await actions.saveConfig({ ...getTemplate('api-research-report')!.build(now), id: SAMPLE_CONFIG_ID, name: 'API Research Report (sample)' })
    restoredSample = true
  }
  actions.setActiveConfig(SAMPLE_CONFIG_ID)
  const state = getState()
  const config = state.configs.find((c) => c.id === SAMPLE_CONFIG_ID)!
  const run = await runSuite('Simulation Lab: all tests', [...BUILTIN_SCENARIOS, ...state.customTests], config)
  actions.addRun(run)
  actions.setBaseline(run.suite, run.id)
  const valid = run.results.find((r) => r.testId === 's01')
  if (valid?.evaluation) {
    const bundle = await buildEvidence({ evaluation: valid.evaluation, jobId: 'sample-1', source: 'simulation' })
    actions.addEvidence('Demo: 01 Valid submission', bundle, 'sample')
  }
  return { restoredSample, passed: run.results.filter((r) => r.status === 'PASS').length, total: run.results.length }
}
