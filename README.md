# ArcPilot

ArcPilot is an open-source developer workbench for creating, simulating, testing, inspecting and debugging ERC-8183 job evaluators and integrations on Arc. It is an independent community project, not affiliated with or endorsed by Arc or Circle.

Built with [Arc Studio](https://studio.arc.io)

Status: read-only testnet tool. Release-readiness review done on 2026-12-25. A live demo is deployed on Vercel, and a real lifecycle (one completion, one refund, 0.01 USDC each) was run on Arc Testnet on 2026-12-27 (see `docs/qa/TESTNET-LIVE-REPORT.md`). Not independently audited. See `docs/RELEASE-CHECKLIST.md`.

## What you can do

- Build evaluator configurations from deterministic rules, version them and compare versions.
- Run 12 built-in job scenarios (and your own) against an evaluator and the job state machine.
- Read a real ERC-8183 job from a contract and see its state, roles, budget, expiry and events.
- Run a conformance matrix against a local model of the draft standard (or a model of the Arc reference implementation's observed behaviour), and compare that model with a deployed contract using read-only `eth_call` probes.
- Generate, export, import and verify evidence bundles with an integrity hash. A bundle can optionally be signed with a wallet (EIP-191, nothing sent onchain), and compared with an inspected onchain job (chain, contract, job ID, state, deliverable commitment, recorded reason, evaluator).
- Track test runs, set a baseline and catch regressions. Export JSON, JUnit XML and Markdown.
- Use the same engine from the command line and from CI.

### The interface

A dark-first command center (with a light theme): a sidebar in four sections, Workspace (Overview, Evaluator Studio, Scenario Lab, Contract Inspector), Verification (Conformance Center, Evidence Vault, Regression History), Deployment (Contract Deployment Lab, Deployment History) and Resources (Documentation, Settings). A top bar shows the workspace, a live Arc Testnet indicator, the read-only status and a search box. Press Ctrl/Cmd + K anywhere to jump to a page, an evaluator, a scenario, an evidence bundle, a run or a guide. The sidebar collapses to icons, and on phones it is a drawer. Destructive actions ask for confirmation. Page names and what changed are listed in `docs/INTERFACE-NOTES.md`.

ERC-8183 is a draft standard and implementations differ. The Arc Testnet reference deployment differs from the draft in several places; they are listed in `docs/qa/CONFORMANCE-REPORT.md` and in the app's Docs.

## Tech stack

React, TypeScript, Vite, Tailwind CSS, viem, Zod, Ajv, Vitest and React Testing Library. Data is stored in your browser (localStorage). There is no backend.

## Development

Prerequisites: [Bun](https://bun.sh).

```bash
bun install
bun run dev        # start the app
bun run test       # unit, security and view tests
bun run check      # lint and typecheck
bunx vite build    # production build
```

### Environment variables

None.

### CLI

```bash
bun run cli list-templates
bun run cli validate-config evaluator.json
bun run cli evaluate --template api-research-report --deliverable report.json --evidence evidence.json
bun run cli run-suite --template api-research-report --junit junit.xml --out run.json
bun run cli verify-evidence evidence.json
```

`run-suite` exits non-zero when a test fails or regresses against `--baseline`. A GitHub Actions example is in `examples/github-actions/arcpilot.yml`.

### MCP server for AI agents

`bun run mcp` starts a read-only Model Context Protocol server over stdio (list templates, validate a config, evaluate a deliverable, verify evidence). It uses the same engine as the app and has no network, file or key access. See the Documentation page for a client configuration.

## Verification scripts

| Command | What it does | Needs |
| --- | --- | --- |
| `bun run qa:testnet` | Read-only checks of the Arc Testnet reference deployment (chain ID, bytecode, ABI selectors, recent jobs) | Network access |
| `bun run qa:fees` | Fee-split and funded-reject checks on a local anvil fork (impersonated admin, stand-in ERC-20, nothing sent to testnet). Needs `anvil` running as shown in the script header | anvil, forge |
| `bun run qa:live` | Sends REAL Arc Testnet transactions (0.01 USDC jobs) from three throwaway wallets whose keys you supply in `KEYS_FILE`. Needs funded wallets. Do not point it at mainnet | Network access, testnet USDC |
| `bun run qa:fork` | Runs the 8-difference conformance suite, lifecycle, authorization and duplicate-settlement tests on a local fork. Sends nothing to testnet | `anvil` (Foundry) running: `anvil --fork-url https://rpc.testnet.arc.io --port 8545 --chain-id 5042002 --silent` |
| `bun run qa:e2e` | Browser suite (79 checks) against a running build | Playwright and Chromium (not project dependencies), `PLAYWRIGHT_MODULE` and `BASE_URL` set |

Results from the last run are in `docs/qa/`.

## Evaluator registry and the Deployment Lab

`contracts/ArcPilotEvaluatorRegistry.sol` is a small, immutable, permissionless contract that records evaluator version hashes onchain. A **test deployment made by a throwaway wallet** exists on Arc Testnet at `0x412b09179cadc78094e365596f365856d7e8b827` (see `docs/qa/REGISTRY-LIVE-REPORT.md`); you can track it in Deployment History or deploy your own copy. The **Contract Deployment Lab** deploys from *your* wallet (never automatically, never to mainnet; see `docs/DEPLOYMENT-LAB.md`), **Deployment History** keeps the records, and the **Registry** tab in Evaluator Studio registers and checks versions. Design: `contracts/ArcPilotEvaluatorRegistry-design.md`; results: `docs/qa/REGISTRY-REPORT.md`. Commands: `forge test`, `bun run build:registry-artifact`, `bun run qa:registry` (local fork), `bun run qa:deploy` (wallet flows on a local fork), `bun run qa:deploy-live` (needs a funded throwaway key; sends real testnet transactions).

Also new in Evaluator Studio: **Coverage** (which rule types the scenarios test both ways), **Compare** (run every scenario on two evaluators), and a **Failure debugger** in the Scenario Lab. The Overview has **Load demo workspace** (labelled sample data).

## Contributing and security

See `CONTRIBUTING.md` and `SECURITY.md`. ArcPilot has not been independently audited.

## Documentation

- `docs/qa/QA-REPORT.md`, `CONFORMANCE-REPORT.md`, `SECURITY-AUDIT.md`, `TESTNET-VERIFICATION.md`
- `docs/KNOWN-LIMITATIONS.md`
- `docs/DEPLOYMENT.md`
- `docs/RELEASE-CHECKLIST.md`
- `docs/IMPLEMENTATION-NOTES.md`

## Presenting it

`docs/DEMO-SCRIPT.md` is an eight-minute walkthrough with the honest caveats to state up front.

## Limits

- Deterministic checks do not establish that a deliverable is accurate or of good quality.
- Passing the local simulation does not prove that a deployed contract is secure.
- A hash proves byte integrity only. Signing is optional, and a signature proves control of one key, not who owns it. Unsigned bundles can be forged consistently.
- ArcPilot never signs or sends transactions.
- `scripts/compass-deploy*.ts` belong to the Arc Studio template and only run inside Arc Studio.

## Evidence Vault: files and reports

The **Files** tab checks the files of a file-submission deliverable against the manifest inside it: each entry becomes verified, corrupted (same name, different bytes), missing or ambiguous, and extra files are reported. Everything is hashed in the browser; nothing is uploaded. The **Reports to share** tab downloads a full verification report (JSON or Markdown, including the file check and the onchain comparison if you ran them) and a share-safe copy that replaces addresses, drops expected and actual values and explanations, and lists what it removed. A redacted copy cannot be re-verified on its own.
