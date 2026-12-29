# ArcPilot: project summary

One-page, facts-only description. Everything here is also in the repository docs; nothing is an estimate.

**What it is.** ArcPilot is an independent, open-source developer workbench for testing ERC-8183 job evaluators and inspecting ERC-8183 jobs on Arc Testnet before they touch real jobs. It is a community project, not affiliated with or endorsed by Arc or Circle. Built with Arc Studio.

**Links**
- Live demo (Arc Testnet only): https://arc-studio-9bdbfdd426054464aba907b6.vercel.app
- Static description page (works without JavaScript): https://arc-studio-9bdbfdd426054464aba907b6.vercel.app/about.html
- Code: https://github.com/arkeshh/arcpilot
- README as plain text: https://raw.githubusercontent.com/arkeshh/arcpilot/main/README.md

**Who it is for.** Developers who write an ERC-8183 evaluator (the party that decides whether a job's deliverable is accepted) or who integrate with an ERC-8183 contract on Arc.

**What it does**
1. Evaluator Studio: build an evaluator from 10 deterministic rule types (JSON Schema, required fields, minimum array items, file manifest, SHA-256 match, file format, expected value, deadline, job expiry, submission metadata), with 5 templates, version history, a diff between versions, a JSON editor and a plain-English description of every rule.
2. Scenario Lab: run 12 standard job scenarios (valid, missing field, wrong hash, late, expired, duplicate, unauthorized and more) and 33 adversarial scenarios through the real evaluator and a local job state machine. Results are computed on every run. Custom scenarios and exports (JSON, JUnit, Markdown) are supported.
3. Contract Inspector: read-only view of a job on Arc Testnet (state, roles, budget, expiry, events, deliverable commitment), with a check that the contract is the implementation ArcPilot was verified against.
4. Conformance Center: a matrix of how the ERC-8183 draft differs from the Arc reference contract (checked on a local fork and on the live testnet), 210 model cases under either the draft or the Arc reference model, and read-only on-chain probes.
5. Evidence Vault: evidence bundles with a recomputed SHA-256 integrity hash, optional wallet signatures, comparison with the job on chain, import and export.
6. Regression History: run history, baselines and regression comparison, also usable in CI through a CLI that exits non-zero on a regression.
7. A read-only MCP server (4 tools) so an AI agent can validate a config, evaluate a deliverable or verify evidence.

**What was verified (all reproducible from the repo)**
- 133 automated tests and a 95-check browser suite pass; a clean clone installs, builds and passes.
- A local fork of Arc Testnet was used to run the Arc reference contract's bytecode: all 8 earlier-noted differences from the draft reproduced, plus 3 more. Fee split arithmetic was checked (18 of 18 checks) with a stand-in ERC-20 because the fork cannot run Arc's USDC token.
- A live Arc Testnet run: 11 real transactions from throwaway wallets, one completion (job 197108) and one refund (job 197109), 0.01 USDC each. 39 of 41 live checks passed; the 2 failures were a wrong balance assumption of mine (on Arc, gas is paid in the same USDC), reconciled from receipts. Report: `docs/qa/TESTNET-LIVE-REPORT.md`.

**Contracts deployed by ArcPilot: none.** It is a web app, CLI and MCP server. It reads the existing ERC-8183 reference deployment on Arc Testnet (proxy `0x0747EEf0706327138c69792bF28Cd525089e4583`, not ours).

**What it does not do (limits)**
- It only runs deterministic checks. A PASS means the rules matched, not that a deliverable is true or good.
- It never signs or sends a transaction. A signature on an evidence bundle proves control of one key, not who owns it; unsigned bundles can be forged.
- It is not an evaluator service and does not settle escrow.
- ERC-8183 is a draft and the Arc reference contract is upgradeable; results are point-in-time.
- The review was done by the author, not independently. Hooks were never exercised. The MCP server has been tested at the protocol level, not with a real MCP client. No LICENSE file has been added yet.
- Similar work exists on Arc: for example Judge Protocol (deterministic evaluator and a 29-rule conformance suite) published the same draft-versus-reference differences first. See `docs/research/COMPETITIVE-LANDSCAPE.md`.

**Key documents in the repo:** `README.md`, `docs/KNOWN-LIMITATIONS.md`, `docs/qa/QA-REPORT.md`, `docs/qa/CONFORMANCE-REPORT.md`, `docs/qa/SECURITY-AUDIT.md`, `docs/qa/TESTNET-LIVE-REPORT.md`, `docs/research/COMPETITIVE-LANDSCAPE.md`, `docs/DEMO-SCRIPT.md`.
