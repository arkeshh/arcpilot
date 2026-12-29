# Competitive landscape on Arc (ERC-8183 tooling)

## Method and limits

Date: 2026-12-27. I ran four web searches and read the results. The project descriptions below come from each project's own README or page, so every claim about what a project does, its tests or its usage is the authors' claim, not something I verified. I did not run their code, read their contracts or audit them. Search results are a sample, not a census: other Arc projects may exist that I did not find. Where I say "I did not see" a feature, I mean it was absent from what I read.

## What I found on Arc

| Project | What it is (from its own description) | Overlap with ArcPilot |
| --- | --- | --- |
| **Judge Protocol** ([repo](https://github.com/vijaygopalbalasa/judge-protocol), [verifier](https://judge-protocol-verifier.vercel.app/)) | A deterministic evaluator contract and service for ERC-8183 jobs. Runs reproducible checkers, signs an EIP-712 verdict, settles escrow. An in-browser verifier re-computes a verdict from chain data. A browser checklist builder turns plain answers into a criteria block. An MCP server exposes it to AI agents. Its README says it is live on Arc testnet and, since 2026-09-28, on Arc mainnet. | **High.** Deterministic checks, a browser verifier, a conformance suite. |
| **Judge Protocol conformance suite** (`docs/CONFORMANCE.md` in the same repo, discussed on [Ethereum Magicians](https://ethereum-magicians.org/t/erc-8183-agentic-commerce/27902?page=22)) | Each of 29 SHALL rules in the ERC-8183 draft is a Foundry test run on a fork against five deployments (the ERC's reference code, Circle's Arc testnet escrow, ArcBounty's Arc mainnet escrow, G2 Jobs, Virtuals on Base). The author reports 25 of 29 for Circle's deployment and names the gaps. | **High.** It found the same differences I found. See "What this means for the earlier posts". |
| **Assay** ([repo](https://github.com/hariFED/assay)) | Trust layer: escrowed jobs, an "AI court" for disputes, a portable reputation score, an evaluator-of-record on Arc's ERC-8183, an SDK. | Low. It judges and scores agents rather than testing evaluators. |
| **AgentScore** ([repo](https://github.com/devorun/agentscore)) | Reputation engine that indexes ERC-8183 job history on Arc Testnet and scores agents, an arbiter that can be a job's evaluator, ERC-8004 feedback, a read-only API and a web app. | Medium. It indexes and visualises jobs, like the Contract Inspector, but for reputation. |
| **Pact** ([repo](https://github.com/eugenennamdi/Pact)) | Outcome verification for ERC-8183 settlement. One condition today: a GitHub pull request merged. Signed verifier attestations, a Proof Center page, a mainnet proof. | Low. A specific evaluator, not a workbench. |
| **Merit** ([repo](https://github.com/Pratiikpy/merit)) | Agents paid per verified work, settlement gated through an IACPHook. Publishes a 275-case adversarial benchmark for its judge. | Low, but the adversarial benchmark idea is relevant. |
| **ArcKit** ([repo](https://github.com/Ridwannurudeen/arckit)) | TypeScript and Python SDKs for ERC-8183, ERC-8004 and USDC on Arc, hook templates, a scaffolding command. | Low. It builds integrations; ArcPilot tests them. |
| **arc-agent-commerce** ([repo](https://github.com/Ridwannurudeen/arc-agent-commerce/)) | A job-pipeline orchestrator on top of ERC-8183 with a dashboard that includes an ACP Jobs Explorer and a public API. | Medium for the explorer part only. |
| Neturion, ArcHive, Stigmetry Agent Hub, arc-acp8183 | Marketplace and job apps with their own UIs or contracts. | Low. |

Outside Arc: an ERC-8183 reference repo and a Rust SDK on other chains, and an indexer called Etheran on Base. They show that SDKs and explorers already exist; I did not see a regression-testing workflow in any of them.

## What this means for the earlier posts

The differences I reported between the ERC-8183 draft and the Arc reference contract (no `expectedBudget` in `fund`, `setBudget` by the provider only, zero-budget `fund`, `submit` from an Open job with a zero budget) were already published by the Judge Protocol author on 2026-10-23 and checked by another participant in the same thread. My work reproduced them independently on a fork and live, and added observations (expiry behaviour, event shape, the fee arithmetic). That is a fair thing to say. Do not describe them as a discovery or as first. Credit the thread when you mention them.

## Where ArcPilot is different

These are differences in kind, judged against what I read. They are not claims that ArcPilot is better.

1. **A workbench, not an evaluator.** Judge Protocol is an evaluator you name on a job. ArcPilot is where you author, version and test any evaluator's rules before you deploy or trust one, including with CI output (JUnit) and baselines to catch regressions. I did not see a regression workflow in the projects above.
2. **Contract-agnostic and visual.** The conformance matrix, the implementation-drift check and the ABI detection work for a deployment you point it at, with plain-language rows. The Foundry suite is stronger as proof for a developer who wants to run tests on a fork; ArcPilot is easier to read and to show to a team.
3. **Evidence handling.** Evidence bundles with an integrity hash, an optional wallet signature and a one-click comparison with the job on chain, in a vault with filters.
4. **Honest limits are built in.** Rows say whether they were observed live, on a fork or only read from source, and source reading is never a pass.

## Where ArcPilot is weaker today

- It is not an evaluator, so it cannot settle escrow or be named on a job.
- No on-chain deployment, no EIP-712 verdicts (its signatures sign a plain message).
- Its conformance matrix is 18 rows plus a model of 210 cases. The Judge Protocol suite tests 29 SHALL rules against five deployments. For rigorous conformance, theirs is more complete.
- Testnet only. Judge Protocol, Pact and others have mainnet activity.
- ~~No MCP server~~ Done 2026-12-27: `bun run mcp` is a dependency-free, read-only stdio server with four tools (list templates, validate a config, evaluate a deliverable, verify evidence). It is a pre-check tool, not a settlement agent.
- One reference deployment verified, one day, with no independent audit.

## How to make it better (in priority order)

1. **Build on, do not duplicate, their conformance work.** Link to the 29-rule results and import them as rows, and verify more deployments (G2 Jobs, ArcBounty's mainnet escrow). The implementation-drift check and ABI detection added on 2026-12-27 are the first step; the next is a deployment picker.
2. **Interoperate with criteria formats.** Judge Protocol writes criteria into the job description and mentions ERC-8412 and ERC-8404 receipts. An import and export for those formats, once I have read their specifications, would let an evaluator authored in ArcPilot be used there. I have not read those specifications, so this is a plan, not a promise.
3. **An adversarial corpus.** Merit's published 275-case benchmark is the right idea. Started 2026-12-27: 33 scenarios (28 guard cases, 5 blind spots) against the sample evaluator, run as their own suite in the Scenario Lab. It is far smaller than Merit's and tied to one sample evaluator; making it run against any evaluator config is still open.
4. **An MCP server** exposing evaluate, validate and verify-evidence. Done 2026-12-27 (see above); not yet tried with a real MCP client, only with a protocol-level test.
5. **Read-only support for Arc mainnet** so real escrow deployments can be inspected. This needs the mainnet notice and your explicit confirmation before any mainnet configuration is added.
6. **Backtesting**: run an evaluator against the deliverables of past jobs, by fetching what each job's submission points to. The chain stores only a hash, so this depends on the deliverables being retrievable.
7. **A hosted, shareable mode** (workspaces on a server) for teams. Everything is browser-local today.

## One-sentence positioning that is true

"ArcPilot is a test bench for ERC-8183 evaluators: write the rules, version them, run them against hostile cases, compare a deployment with the draft, and keep evidence you can check. It is not an evaluator and it does not settle anything."
