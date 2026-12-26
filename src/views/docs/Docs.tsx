import { useState, type ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { RULE_DEFAULTS } from '@/engine/templates'
import { RULE_TYPES } from '@/engine/types'
import { Code, Notice, PageHeader, Tabs } from '@/ui/primitives'
import { KNOWN_GAPS } from './knownGaps'

type Tab = 'start' | 'rules' | 'sdk' | 'gaps' | 'security' | 'roadmap'

const LINKS: Array<[string, string]> = [
  ['ERC-8183: Agentic Commerce (draft)', 'https://eips.ethereum.org/EIPS/eip-8183'],
  ['ERC-8004: Trustless Agents', 'https://eips.ethereum.org/EIPS/eip-8004'],
  ['Arc documentation', 'https://docs.arc.io/'],
  ['Arc: deploy on Arc Testnet', 'https://docs.arc.io/arc/tutorials/deploy-on-arc'],
  ['Arc: running an ERC-8183 flow', 'https://www.arc.io/blog/running-an-agentic-economic-flow-on-arc-with-erc-8183'],
  ['x402', 'https://www.x402.org/'],
]

const CI = `name: arcpilot
on: [push, pull_request]
jobs:
  evaluator-tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile
      - run: bun run cli validate-config evaluators/my-evaluator.json
      - run: bun run cli run-suite --config evaluators/my-evaluator.json --junit arcpilot-junit.xml
      - uses: actions/upload-artifact@v4
        if: always()
        with: { name: arcpilot-results, path: arcpilot-junit.xml }`

const SDK = `import { evaluate, runSuite, BUILTIN_SCENARIOS, getTemplate, buildEvidence, verifyEvidence } from './src/engine'

const config = getTemplate('api-research-report')!.build()
const run = await runSuite('my suite', BUILTIN_SCENARIOS, config)
console.log(run.results.filter((r) => r.status === 'FAIL'))

const evaluation = await evaluate(config, {
  rawDeliverable: '{"title":"x","summary":"y","sources":[]}',
  submittedAt: 1_800_003_600, evaluatedAt: 1_800_007_200, jobExpiredAt: 1_800_172_800,
})
const bundle = await buildEvidence({ evaluation, jobId: '42', chainId: 5042002 })
console.log((await verifyEvidence(bundle)).ok)`

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="card p-5 grid gap-3"><h2 className="display text-xl font-semibold">{title}</h2><div className="text-sm text-muted grid gap-3 text-pretty max-w-[75ch]">{children}</div></section>
}

export default function Docs() {
  const [tab, setTab] = useState<Tab>('start')
  return (
    <div>
      <PageHeader title="Documentation" subtitle="How ArcPilot works, what it can and cannot tell you, and where the standard and its implementations disagree." />
      <div className="mb-5"><Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'start', label: 'Getting started' }, { id: 'rules', label: 'Rule reference' }, { id: 'sdk', label: 'SDK, CLI and CI' }, { id: 'gaps', label: 'Known gaps' }, { id: 'security', label: 'Security and limits' }, { id: 'roadmap', label: 'Roadmap' }]} /></div>
      <div className="grid gap-5">
        {tab === 'start' && (
          <>
            <Section title="What ArcPilot is">
              <p>ArcPilot is an independent, community-built workbench for developers who write ERC-8183 evaluators or integrate with ERC-8183 contracts on Arc. It is not an escrow protocol, a marketplace, or an AI judge. It helps you define deterministic acceptance checks, test them, inspect real jobs, and keep reproducible evidence.</p>
              <p>ArcPilot is not affiliated with or endorsed by Arc or Circle. ERC-8183 is a draft standard.</p>
            </Section>
            <Section title="A typical workflow">
              <ol className="list-decimal pl-5 grid gap-1.5">
                <li>Create an evaluator in the Evaluator Studio, starting from a template.</li>
                <li>Run the built-in scenarios in the Simulation Lab, then add your own failing cases.</li>
                <li>Save a baseline in Reports and re-run after every change to catch regressions.</li>
                <li>Generate an evidence bundle for a run and verify its integrity.</li>
                <li>Inspect a real job in the Job Inspector and compare the local model with the contract using eth_call in Conformance.</li>
              </ol>
            </Section>
            <Section title="Roles and states">
              <p>A job has a client, a provider and an evaluator. States: Open, Funded, Submitted, then one of Completed, Rejected or Expired. The client funds, the provider submits, and only the evaluator completes or rejects after submission. After expiry anyone can trigger the refund.</p>
            </Section>
            <Section title="References">
              <ul className="grid gap-1.5">{LINKS.map(([l, u]) => <li key={u}><a className="inline-flex items-center gap-1.5 text-accent hover:underline" href={u} target="_blank" rel="noopener noreferrer">{l}<ExternalLink size={12} /></a></li>)}</ul>
            </Section>
          </>
        )}
        {tab === 'rules' && (
          <Section title="Deterministic rule types">
            <p>Every rule has an ID, a type, a version, a configuration, and produces an expected value, an actual value, a result and an explanation. Rules are declarative data: ArcPilot never runs JavaScript, Python or shell code from a configuration.</p>
            <div className="grid gap-2">{RULE_TYPES.map((t) => <div key={t} className="card-inner p-3"><div className="font-semibold text-ink">{RULE_DEFAULTS[t].label} <span className="mono text-xs text-subtle">{t}</span></div><div className="mt-0.5">{RULE_DEFAULTS[t].help}</div></div>)}</div>
            <Notice>Deterministic validation checks declared, mechanical properties. It does not establish that a report is factually accurate or of good quality.</Notice>
          </Section>
        )}
        {tab === 'sdk' && (
          <>
            <Section title="SDK">
              <p>The engine in <span className="mono">src/engine</span> is plain TypeScript with no UI or blockchain dependency. Import it from scripts, tests or your own tools.</p>
              <Code>{SDK}</Code>
            </Section>
            <Section title="CLI">
              <p>Commands (run with <span className="mono">bun run cli</span>): <span className="mono">validate-config</span>, <span className="mono">evaluate</span>, <span className="mono">run-suite</span>, <span className="mono">verify-evidence</span>, <span className="mono">list-templates</span>. <span className="mono">run-suite</span> exits with a non-zero code when a test fails or regresses against <span className="mono">--baseline</span>.</p>
            </Section>
            <Section title="GitHub Actions"><Code>{CI}</Code></Section>
          </>
        )}
        {tab === 'gaps' && (
          <Section title="Draft text versus the Arc Testnet reference implementation">
            <p>Compared by reading the draft on eips.ethereum.org and the verified source of the implementation behind the Arc Testnet reference proxy. Never assume a signature or behaviour without checking the contract you target.</p>
            <div className="overflow-x-auto"><table className="tbl min-w-[760px]"><thead><tr><th>Topic</th><th>Draft text</th><th>Reference implementation</th><th>In ArcPilot</th></tr></thead>
              <tbody>{KNOWN_GAPS.map((g) => <tr key={g.topic}><td className="font-medium text-ink">{g.topic}</td><td>{g.draft}</td><td>{g.reference}</td><td>{g.effect}</td></tr>)}</tbody></table></div>
            <p>Other uncertainties: hook ABIs are not decoded beyond the core events, the reference deployment can be upgraded (it is behind an upgradeable proxy), and the draft may change.</p>
          </Section>
        )}
        {tab === 'security' && (
          <>
            <Section title="What integrity means">
              <p>A SHA-256 hash proves byte integrity: these exact bytes produce this hash. It does not prove who created a bundle, that the deliverable is correct, or that an evaluator can be trusted. Evidence bundles are not signed.</p>
            </Section>
            <Section title="Chain access">
              <p>Chain access is read-only: eth_getCode, eth_call, eth_getLogs and block reads. ArcPilot never signs or sends a transaction. The probe feature simulates calls from role addresses with eth_call, which changes nothing on chain. Connecting a wallet is optional and unused for signing.</p>
            </Section>
            <Section title="Untrusted input">
              <p>Deliverables, job descriptions and imported files are treated as data. JSON Schemas must be self-contained (remote references are rejected) and deliverables are capped at 1 MB. Very complex regular expressions inside a user-supplied schema can still be slow in your browser.</p>
            </Section>
            <Section title="Limits of simulation">
              <p>The local state machine models the draft text. Passing it does not prove that a deployed contract is secure. Use the on-chain verification tab for contract-specific differences, and an independent audit for security.</p>
            </Section>
          </>
        )}
        {tab === 'roadmap' && (
          <Section title="Integration ideas">
            <ul className="list-disc pl-5 grid gap-1.5">
              <li>ERC-8004: record evaluation outcomes as reputation feedback, using the evidence integrity hash as the feedback hash.</li>
              <li>x402: price per-call evaluator checks as paid endpoints.</li>
              <li>An optional backend for shared team suites and a hosted evidence store.</li>
              <li>Signed evidence bundles (EIP-712) so authenticity can be checked as well as integrity.</li>
            </ul>
            <p>These are not built. Nothing in this version depends on them.</p>
          </Section>
        )}
      </div>
    </div>
  )
}
