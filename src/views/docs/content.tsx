import type { ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { BUILTIN_SCENARIOS } from '@/engine/scenarios'
import { ADVERSARIAL_SCENARIOS } from '@/engine/adversarial'
import { RULE_DEFAULTS } from '@/engine/templates'
import { RULE_TYPES } from '@/engine/types'
import { Code, Notice } from '@/ui/primitives'
import { KNOWN_GAPS } from './knownGaps'

const LINKS: Array<[string, string]> = [
  ['ERC-8183: Agentic Commerce (draft)', 'https://eips.ethereum.org/EIPS/eip-8183'],
  ['ERC-8004: Trustless Agents', 'https://eips.ethereum.org/EIPS/eip-8004'],
  ['Arc documentation', 'https://docs.arc.io/'],
  ['Arc: deploy on Arc Testnet', 'https://docs.arc.io/arc/tutorials/deploy-on-arc'],
  ['Arc: running an ERC-8183 flow', 'https://www.arc.io/blog/running-an-agentic-economic-flow-on-arc-with-erc-8183'],
  ['x402', 'https://www.x402.org/'],
]

export const CI = `name: arcpilot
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

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card p-5 grid gap-3">
      <h2 className="display text-lg font-semibold">{title}</h2>
      <div className="text-sm text-muted grid gap-3 text-pretty max-w-[78ch]">{children}</div>
    </section>
  )
}

const M = ({ children }: { children: ReactNode }) => <span className="mono text-ink-2">{children}</span>

export const DOC_BODIES: Record<string, () => ReactNode> = {
  start: () => (
    <>
      <Section title="What ArcPilot is">
        <p>ArcPilot is an independent, community-built workbench for developers who write ERC-8183 evaluators or integrate with ERC-8183 contracts on Arc. It is not an escrow protocol, a marketplace, or an AI judge. It helps you define deterministic acceptance checks, test them, inspect real jobs, and keep reproducible evidence.</p>
        <p>ArcPilot is not affiliated with or endorsed by Arc or Circle. ERC-8183 is a draft standard.</p>
      </Section>
      <Section title="A typical workflow">
        <ol className="list-decimal pl-5 grid gap-1.5">
          <li>Create an evaluator in the Evaluator Studio, starting from a template.</li>
          <li>Run the built-in scenarios in the Scenario Lab, then add your own failing cases.</li>
          <li>Set a baseline in Regression History and re-run after every change to catch regressions.</li>
          <li>Generate an evidence bundle for a result and verify its integrity in the Evidence Vault.</li>
          <li>Inspect a real job in the Contract Inspector and compare the local model with the contract using eth_call in the Conformance Center.</li>
        </ol>
      </Section>
      <Section title="Roles and states">
        <p>A job has a client, a provider and an evaluator. States: Open, Funded, Submitted, then one of Completed, Rejected or Expired. The client funds, the provider submits, and only the evaluator completes or rejects after submission. After expiry anyone can trigger the refund.</p>
      </Section>
      <Section title="Where your data lives">
        <p>Everything is saved in this browser. There is no account and no server. Use Settings, Local data to export a backup, restore one, or delete data.</p>
      </Section>
      <Section title="References">
        <ul className="grid gap-1.5">{LINKS.map(([l, u]) => <li key={u}><a className="inline-flex items-center gap-1.5 text-accent hover:underline" href={u} target="_blank" rel="noopener noreferrer">{l}<ExternalLink size={12} /></a></li>)}</ul>
      </Section>
    </>
  ),
  evaluators: () => (
    <>
      <Section title="Deterministic rule types">
        <p>Every rule has an ID, a type, a version, a configuration, and produces an expected value, an actual value, a result and an explanation. Rules are declarative data: ArcPilot never runs JavaScript, Python or shell code from a configuration.</p>
        <div className="grid gap-2">{RULE_TYPES.map((t) => <div key={t} className="card-inner p-3"><div className="font-semibold text-ink">{RULE_DEFAULTS[t].label} <span className="mono text-xs text-subtle">{t}</span></div><div className="mt-0.5">{RULE_DEFAULTS[t].help}</div></div>)}</div>
        <Notice>Deterministic validation checks declared, mechanical properties. It does not establish that a report is factually accurate or of good quality.</Notice>
      </Section>
      <Section title="Versions and groups">
        <p>Saving a change creates a new configuration version and a new configuration hash. Evidence bundles record both, so a result can be traced to the exact rules that produced it. The Visual builder groups rules (Structure, Integrity, Business logic, Timing, Submission metadata) only to organise the view; groups are not saved in the configuration.</p>
        <p>JSON Schemas must be self-contained. The keywords <M>pattern</M>, <M>patternProperties</M> and <M>uniqueItems</M> are refused because a deliverable from an untrusted provider could make them freeze the browser.</p>
      </Section>
    </>
  ),
  scenarios: () => (
    <>
      <Section title="Built-in scenarios">
        <p>Twelve scenarios run a synthetic API research report job with synthetic addresses and a fixed clock. Each one runs the real evaluator and the local job state machine, so results are computed on every run. They expect the rule IDs of the API Research Report template.</p>
        <ol className="list-decimal pl-5 grid gap-1">{BUILTIN_SCENARIOS.map((s) => <li key={s.id}><b className="text-ink-2">{s.name}</b>{s.description ? `: ${s.description}` : ''}</li>)}</ol>
      </Section>
      <Section title="Adversarial scenarios">
        <p>{ADVERSARIAL_SCENARIOS.length} more scenarios probe boundaries, hash formats, parser quirks, authorization and job states. <b className="text-ink-2">Guard</b> cases are ones a sound evaluator must get right (a deadline off by one second, a trimmed hash, a hostile <M>__proto__</M> key). <b className="text-ink-2">Blind spot</b> cases are ones deterministic rules cannot catch (three empty sources still count as three, a look-alike "TODO" is not "TODO"); they pass because ArcPilot behaves as documented, so nobody mistakes a rule PASS for a quality check. They run as their own suite with <b className="text-ink-2">Run adversarial</b>, so the standard suite's baseline is untouched.</p>
      </Section>
      <Section title="Custom scenarios and exports">
        <p>Create a scenario, edit it, duplicate it, or duplicate a built-in one as a starting point. Results export as JSON, JUnit XML or Markdown. Running the whole suite records a run in Regression History.</p>
        <Notice>A PASS means the evaluator and the local model behaved as the scenario expected. It does not mean a deliverable is accurate, and the local model is not a deployed contract.</Notice>
      </Section>
    </>
  ),
  contracts: () => (
    <>
      <Section title="Reading a job">
        <p>The Contract Inspector is read-only. It reads <M>getJob</M> and scans block ranges for the job's events with <M>eth_getLogs</M>, starting from the chain head and going back by the lookback you choose. An older job can show its state without its history until you scan further back. The public RPC is rate-limited, so scans can be slow.</p>
        <p>Two ABI profiles exist because the reference deployment differs from the draft. Never assume a signature or behaviour without checking the contract you target.</p>
      </Section>
      <Section title="Draft text versus the Arc Testnet reference implementation">
        <p>Compared by reading the draft on eips.ethereum.org and the verified source of the implementation behind the Arc Testnet reference proxy.</p>
        <div className="overflow-x-auto"><table className="tbl min-w-[760px]"><thead><tr><th>Topic</th><th>Draft text</th><th>Reference implementation</th><th>In ArcPilot</th></tr></thead>
          <tbody>{KNOWN_GAPS.map((g) => <tr key={g.topic}><td className="font-medium text-ink">{g.topic}</td><td>{g.draft}</td><td>{g.reference}</td><td>{g.effect}</td></tr>)}</tbody></table></div>
        <p>Other uncertainties: hook ABIs are not decoded beyond the core events, the reference deployment can be upgraded (it is behind an upgradeable proxy), and the draft may change.</p>
      </Section>
    </>
  ),
  evidence: () => (
    <>
      <Section title="Integrity, signatures and truth are different things">
        <p>A SHA-256 hash proves byte integrity: these exact bytes produce this hash. An optional wallet signature shows that someone who controls a key signed the bundle's integrity hash. It does not show who owns the key. Neither proves that the deliverable is correct or that an evaluator can be trusted.</p>
      </Section>
      <Section title="What a bundle contains">
        <p>The schema and ArcPilot version, run ID, job ID, chain and contract when known, the deliverable hash, the evaluator ID, version and configuration hash, every rule check with expected and actual values, the verdict and reason, a timestamp, a suggested bytes32 reason, and the integrity hash. Importing recomputes the hash and cross-checks the result against the checks.</p>
      </Section>
      <Section title="Comparing a bundle with a real job">
        <p>After inspecting a job in the Contract Inspector, a bundle can be compared with what the chain says: chain, contract, job ID, verdict against state, deliverable commitment, recorded reason and evaluator signature. A mismatch means the bundle contradicts the chain. An unconfirmed row means the chain cannot confirm it, for example because the contract stores a commitment with a different hash function.</p>
      </Section>
    </>
  ),
  conformance: () => (
    <>
      <Section title="The conformance matrix">
        <p>Compares what the draft requires with what the Arc reference contract was observed to do, with a status for each row: Pass, Fail, Different, Unsupported or Not tested. Evidence is labelled Live testnet, Local fork or Source reading, and source reading alone is never counted as a pass. The rows come from the fork run of 2026-12-25 and the live Arc Testnet run of 2026-12-27.</p>
      </Section>
      <Section title="Model cases and profiles">
        <p>The model cases are written from the draft text. The Model switch chooses between the draft profile and an Arc reference profile that follows the observed behaviour (setBudget by the provider only, zero-budget funding, no expiry check on submit, complete and reject). The strict expiry option applies to the draft profile only.</p>
      </Section>
      <Section title="On-chain probes">
        <p>Probes simulate each action from each role with <M>eth_call</M> and compare the contract's answer with the model. No transaction is sent. If the RPC rate-limits a call, that probe is reported as unavailable and the result is marked incomplete rather than guessed. Agreement on a finished job is weak evidence, because every write reverts there.</p>
      </Section>
    </>
  ),
  cli: () => (
    <>
      <Section title="SDK">
        <p>The engine in <M>src/engine</M> is plain TypeScript with no UI or blockchain dependency. Import it from scripts, tests or your own tools.</p>
        <Code>{SDK}</Code>
      </Section>
      <Section title="CLI">
        <p>Commands (run with <M>bun run cli</M>): <M>validate-config</M>, <M>evaluate</M>, <M>run-suite</M>, <M>verify-evidence</M>, <M>list-templates</M>. <M>run-suite</M> exits with a non-zero code when a test fails or regresses against <M>--baseline</M>. <M>verify-evidence</M> also checks an optional signature.</p>
      </Section>
      <Section title="MCP server for AI agents">
        <p><M>bun run mcp</M> starts a read-only Model Context Protocol server over stdio with four tools: <M>list_templates</M>, <M>validate_config</M>, <M>evaluate_deliverable</M> and <M>verify_evidence</M>. It runs the same engine as the app and has no network, file or key access, so an agent can check a deliverable against an evaluator but cannot send a transaction. A PASS is still only a rule check.</p>
        <Code>{'{ "mcpServers": { "arcpilot": { "command": "bun", "args": ["run", "mcp"], "cwd": "/path/to/arcpilot" } } }'}</Code>
      </Section>
    </>
  ),
  ci: () => (
    <Section title="GitHub Actions">
      <p>Run the evaluator tests on every push and keep the JUnit report as an artifact.</p>
      <Code>{CI}</Code>
    </Section>
  ),
  security: () => (
    <>
      <Section title="Chain access">
        <p>Chain access is read-only: eth_getCode, eth_call, eth_getLogs and block reads. ArcPilot never signs or sends a transaction. The probe feature simulates calls from role addresses with eth_call, which changes nothing on chain. Connecting a wallet is optional and is used only if you choose to sign an evidence bundle.</p>
      </Section>
      <Section title="Untrusted input">
        <p>Deliverables, job descriptions and imported files are treated as data. JSON Schemas must be self-contained (remote references are rejected), deliverables are capped at 1 MB, imports at 2,000,000 characters, and schema keywords that can cause catastrophic backtracking are refused.</p>
      </Section>
      <Section title="Limits of simulation">
        <p>The local state machine models the draft text. Passing it does not prove that a deployed contract is secure. Use the Conformance Center for contract-specific differences, and an independent audit for security. ArcPilot has not been independently audited.</p>
      </Section>
    </>
  ),
  roadmap: () => (
    <Section title="Integration ideas">
      <ul className="list-disc pl-5 grid gap-1.5">
        <li>ERC-8004: record evaluation outcomes as reputation feedback, using the evidence integrity hash as the feedback hash.</li>
        <li>x402: price per-call evaluator checks as paid endpoints.</li>
        <li>An optional backend for shared team suites and a hosted evidence store.</li>
        <li>EIP-712 typed-data signatures for evidence bundles (current signatures sign a plain message).</li>
      </ul>
      <p>These are not built. Nothing in this version depends on them.</p>
    </Section>
  ),
}
