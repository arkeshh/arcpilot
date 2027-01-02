# Release checklist

Legend: [x] done and evidenced, [ ] not done. Nothing is ticked without a result behind it.

## Code health

- [x] `bun run check` (lint then typecheck): 0 warnings, 0 errors
- [x] `bun run test`: 12 files, 133 tests pass
- [x] `bunx vite build`: succeeds (large-chunk warning, see limitations)
- [x] Clean checkout: copied without `node_modules`, `.env` or build output, then `bun install --frozen-lockfile`, `bun run check`, tests, build and CLI all passed
- [x] `.gitignore` present (it was missing); `.env` and recovery files ignored
- [x] No secrets in the production bundle (RPC token searched for and absent)
- [x] Environment variable handling: the app reads none (`import.meta.env` is not used for configuration)
- [ ] Dependency advisories: 39 reported, all transitive via the template's Circle and wallet SDKs (see SECURITY-AUDIT R-5). Not resolved

## Functional QA

- [x] Browser suite: 95 of 95 checks pass in headless Chromium (after the 2026-12-27 interface redesign and the implementation, RPC and fee additions) (`docs/qa/QA-REPORT.md`). Two checks depend on the public RPC and failed intermittently in earlier runs; see the report
- [x] Fresh browser profile used for the suite
- [x] Dark and light themes, 375, 768 and 1440 px, all 8 views: no horizontal overflow
- [x] CLI: every command, success and failure exit codes (`docs/qa/cli-results.txt`)
- [ ] Manual click-through on a real phone and in Safari and Firefox
- [ ] Keyboard-only and screen-reader pass
- [ ] Browser file-picker import and export

## ERC-8183 and testnet

- [x] Eight known differences reproduced and documented (`docs/qa/CONFORMANCE-REPORT.md`)
- [x] Live reads: chain ID, RPC, proxy and implementation bytecode, ABI selectors, jobs and events (`docs/qa/TESTNET-VERIFICATION.md`)
- [x] Lifecycle, refund, unauthorized and duplicate paths executed on a local fork (not on testnet)
- [x] Real lifecycle transactions on Arc Testnet (completion and refund, 11 transactions, approved by the owner): `docs/qa/TESTNET-LIVE-REPORT.md`. 39 of 41 live checks passed; the 2 failures were a flaw in my balance checks (gas is paid in the same USDC), reconciled from receipts
- [x] Non-zero budget payout and refund verified live (0.01 USDC)
- [x] Fee split verified on a local fork (2% platform, 1% evaluator): exact payouts, payouts always sum to the budget, no fee on reject or expiry refund. Used a stand-in ERC-20 because anvil cannot run Arc's USDC token, so not verified with the real token and not live (`docs/qa/fork-fees-results.json`)
- [ ] Hooks NOT verified: none was executed anywhere
- [ ] Hooks verified
- [x] Model profile for the Arc reference implementation agrees with the real contract on all 9 fork comparisons (`docs/qa/fork-results-reference-profile.json`)

## Security

- [x] Threat model and adversarial tests written and passing (`docs/qa/SECURITY-AUDIT.md`)
- [x] 9 issues fixed (S-1 to S-9)
- [x] Optional wallet signatures and comparison of a bundle with an inspected job added (R-1, R-2 partly mitigated)
- [ ] Open: unsigned bundles remain forgeable; signing was not tested with a real wallet; the comparison is manual. Must stay documented
- [ ] Independent external audit: not done and not claimed

## Documentation

- [x] README updated
- [x] `docs/IMPLEMENTATION-NOTES.md` updated
- [x] `docs/KNOWN-LIMITATIONS.md`, `docs/DEPLOYMENT.md`
- [x] In-app Docs list the eight differences and the limits
- [x] `docs/DEMO-SCRIPT.md` for presenting to the team

## Deployment

- [x] Public testnet deployment on Vercel (3 smoke checks on the live URL; the full 82-check suite was run on the local build only)
- [ ] Deployed URL verified independently with `scripts/qa/e2e.mjs`
- URL: (none yet)
- Verified on: (not yet)

## Decision

The code is ready for a public **read-only testnet demo** once a host is connected. It is not ready to be described as verified end to end on testnet, because live transactions were not run.

## 2026-12-29: published state

- [x] Pushed to https://github.com/arkeshh/arcpilot (commit `95b9352`). A clean clone of that commit installs with `--frozen-lockfile`, passes `bun run check` and all 133 tests, builds, answers a ping from the MCP server and runs the CLI.
- [x] Vercel demo redeployed with the current interface. Checked in a real browser against the live URL: the Scenario Lab runs the 12 standard and the 33 adversarial scenarios with none failing, the Overview reads the live Arc Testnet block, and there were no page errors. The full 95-check suite was run on the local build, not on the deployed copy.
- [ ] No `LICENSE` file yet (decision deferred), so the code is "all rights reserved" by default.

## 2026-01-02: registry and Deployment Lab

- [x] Registry contract: 61 Foundry tests, 100% coverage, two automated reviews without material findings, Slither with no High or Medium findings, 30 of 30 local-fork checks (`docs/qa/REGISTRY-REPORT.md`).
- [x] Deployment Lab, Deployment History, Registry/Coverage/Compare tabs, Failure debugger, demo workspace: unit tests and a 20-check wallet-flow browser test on a local fork (`bun run qa:deploy`).
- [x] **Test deployment** on Arc Testnet by a throwaway wallet through the Lab with a scripted stand-in wallet: deploy, publish and deprecate all confirmed, 19 of 19 checks, code byte-identical to the build (`docs/qa/REGISTRY-LIVE-REPORT.md`, `0x412b09179cadc78094e365596f365856d7e8b827`).
- [ ] **Not yet done by you.** Your own deployment from a real wallet has not happened; run it yourself from the Lab (`docs/DEPLOYMENT-LAB.md`)
- [ ] No real wallet extension (MetaMask or similar) has been tested.

- [x] Evidence Vault: file check (missing, corrupted), verification report download, share-safe report (12 unit tests, browser test 113 of 113).
