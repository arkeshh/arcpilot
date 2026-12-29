export interface DocTopic {
  id: string
  title: string
  summary: string
}

/** The documentation topics, in reading order. The command palette and the Documentation page both read this list. */
export const DOC_TOPICS: DocTopic[] = [
  { id: 'start', title: 'Getting started', summary: 'What ArcPilot is, the typical workflow, roles and states' },
  { id: 'evaluators', title: 'Evaluators', summary: 'The ten deterministic rule types and what they can prove' },
  { id: 'scenarios', title: 'Scenarios', summary: 'The twelve built-in scenarios and custom tests' },
  { id: 'contracts', title: 'Contracts', summary: 'Reading jobs, and where the draft and the Arc reference contract differ' },
  { id: 'evidence', title: 'Evidence', summary: 'Integrity hashes, signatures and comparing a bundle with a job' },
  { id: 'conformance', title: 'Conformance', summary: 'Local model, reference profile and on-chain probes' },
  { id: 'cli', title: 'CLI and SDK', summary: 'Commands, exit codes and the plain TypeScript engine' },
  { id: 'ci', title: 'GitHub Actions', summary: 'Run evaluator tests on every push' },
  { id: 'security', title: 'Security and limits', summary: 'What ArcPilot does not prove' },
  { id: 'roadmap', title: 'Roadmap', summary: 'Ideas that are not built yet' },
]
