# ArcPilot manual QA report

Date: 2026-12-25, updated 2026-12-26 after the signature, evidence-binding and reference-profile work. Build under test: production build (`bunx vite build`, served with `vite preview`). The product in this repository is **ArcPilot**; the request called it "ProofFlow", and this report treats them as the same project.

Method: a Playwright script drives the real UI in headless Chromium 161 (`scripts/qa/e2e.mjs`). It starts from an empty browser profile, so it also covers the fresh-session case. Every status below comes from that run (`docs/qa/e2e-results.json`) or from the commands quoted. Nothing was filled in by hand. "Manual" here means exercised through the UI the way a user would, not unit-tested; a human has not additionally clicked through it on a physical device.

## Result

| Area | Checks | PASS | FAIL | BLOCKED / NOT TESTED |
| --- | --- | --- | --- | --- |
| Functional flows (F01-F30, F13 split in two, plus F25b) | 32 | 32 | 0 | see list below |
| Layout: 3 viewports x 2 themes x 8 views | 48 | 48 | 0 | |
| Mobile menu | 1 | 1 | 0 | |
| Console and page errors | 1 | 1 | 0 | |
| **Total** | **82** | **82** | **0** | |

Defects found by this run and fixed before the final run are listed under "Defects found".

## Functional checks

| ID | What was checked | Status |
| --- | --- | --- |
| F01 | Dashboard renders, quick actions present, SAMPLE labelling present, Arc Testnet RPC status resolves to "connected" | PASS |
| F02 | Sidebar reaches all 8 views | PASS |
| F03 | Studio: duplicate evaluator | PASS |
| F04 | Studio: all 10 rule types can be added and render their form (rule count 7 to 17) | PASS |
| F05 | Studio: preview validates, Save creates version 2 | PASS |
| F06 | Studio: version diff shows exactly the 10 added rules | PASS |
| F07 | Studio: quick evaluation returns verdict "complete" for the valid report | PASS |
| F08 | Studio: export downloads valid evaluator JSON (7 rules) | PASS |
| F09 | Studio: not-JSON and invalid configs are rejected; valid JSON imports | PASS |
| F10 | Studio: blank evaluator created and deleted | PASS |
| F11 | Lab: all 12 scenarios run and pass for the sample evaluator | PASS |
| F12 | Lab: a scenario shows per-rule results and the failing rule | PASS |
| F13a | Lab: with a changed evaluator 7 of 12 scenarios fail (results are computed) | PASS |
| F13b | Lab: back on the sample evaluator all 12 pass again | PASS |
| F14 | Lab: custom test create, edit, duplicate, delete | PASS |
| F15 | Lab: JSON, JUnit and Markdown exports download and have the expected content | PASS |
| F16 | Evidence: generate from a result, verified, export | PASS |
| F25b | Conformance: a notice explains that agreement on a finished job is weak evidence | PASS |
| F29 | Conformance: the Arc reference profile passes all cases checked against it, and the draft profile is restored | PASS |
| F30 | Evidence: UNSIGNED shown, sign button disabled without a wallet, comparison with the inspected job shows MISMATCH and the contradiction notice for a sample bundle | PASS |
| F17 | Evidence: tampered bundle flagged "Integrity check FAILED"; schema-invalid bundle rejected | PASS |
| F18 | Evidence: untampered re-import verifies; a wrong deliverable is reported as not matching | PASS |
| F19 | Reports: run, set baseline, change evaluator, run again: 8 regressions reported | PASS |
| F20 | Conformance: matrix passes, status filter and custom case work | PASS |
| F21 | Conformance: on-chain tab asks for an inspected job first | PASS |
| F22 | Inspector: invalid address and invalid job ID are rejected | PASS |
| F23 | Inspector: nonexistent job and a non-ERC-8183 address give clear errors | PASS |
| F24 | Inspector: reads real job 196940 and its events from Arc Testnet | PASS |
| F25 | Conformance: 28 on-chain probes (eth_call) ran; job was terminal, so agreement is weak evidence (see below) | PASS |
| F26 | Dark/light theme toggle | PASS |
| F27 | Data persists across a reload | PASS |
| F28 | Docs: all tabs render; known-gaps table lists 8 differences | PASS |

Layout checks assert that the page never scrolls horizontally (document width <= viewport width) at 375, 768 and 1440 px in both themes on all 8 views, and that the mobile sidebar is hidden until the menu button is used. Screenshots are in `docs/qa/screenshots/`.

## Rule and engine coverage (automated)

All 10 rule types have pass and fail cases in `src/engine/__tests__/rules.test.ts` (33 tests). All 12 simulation scenarios are asserted by the Lab (F11) and the CLI. Conformance matrix: 207 cases, all passing against the local model.

## SDK and CLI

Run in a clean temp directory; output in `docs/qa/cli-results.txt`.

| Command | Case | Exit | Status |
| --- | --- | --- | --- |
| list-templates | | 0 | PASS |
| validate-config | missing file / not JSON / empty rules | 1 | PASS |
| validate-config | valid template | 0 | PASS |
| evaluate | valid deliverable, writes evidence | 0 | PASS |
| evaluate | deliverable missing fields | 1 | PASS |
| evaluate | no `--deliverable` | 2 | PASS |
| verify-evidence | untouched bundle | 0 | PASS |
| verify-evidence | edited bundle | 1 | PASS |
| verify-evidence | not a bundle | 1 | PASS |
| run-suite | template, JUnit and JSON output | 0 | PASS |
| run-suite | against own baseline | 0 | PASS |
| run-suite | evaluator without hash rule vs baseline: 1 regression | 1 | PASS |
| unknown command | prints usage | 2 | PASS |

## Defects found by QA and fixed

| # | Found by | Defect | Fix |
| --- | --- | --- | --- |
| Q1 | Layout checks | Dashboard, Evidence and Conformance pages scrolled sideways on phones (single-column grids grew to the width of their widest child; an unscrollable table; a long unbreakable error string) | Single-column grids now use `minmax(0, 1fr)`; table wrapped in a scroll container; long text wraps |
| Q2 | F25 | On-chain probe showed "MODEL AND CONTRACT AGREE" after the first probe while 27 were still running | Verdict is withheld until all probes finish |
| Q3 | Console log (HTTP 429) | A rate-limited RPC call was recorded as a contract "revert", which could hide a real divergence | RPC errors are now "unavailable", retried, and the summary says INCOMPLETE if any remain |
| Q4 | Review of F25 | Agreement on a finished job says almost nothing | Notice added telling the user to inspect an Open, Funded or Submitted job |

## Not tested (stated openly)

- Browsers other than headless Chromium, and real phones or tablets (layouts were checked at those widths in Chromium only).
- Wallet connection. The Connect Wallet button renders, but no wallet extension was available, so connecting and signing were not exercised. ArcPilot never signs, so this does not affect any other check.
- Choosing a file through the browser file picker for import and export. Import was tested by pasting JSON; downloads were tested.
- Per-field editing of every rule form. All 10 forms render and were saved; the rule logic is covered by the engine tests rather than by typing into each field.
- Formal accessibility audit, screen-reader testing, keyboard-only traversal.
- Load or soak testing.

## Console output

During the final run the browser logged 4 `Failed to load resource: ... 429` messages. They are the public Arc Testnet RPC rate-limiting the 28-call probe and the event scan; the app retried and finished all 28 probes without any "unavailable" row. No uncaught page errors occurred.


## Flakiness and what it taught (2026-12-26 re-run)

Two checks failed intermittently across re-runs, and both failures were real findings rather than test noise:

- **F25 (on-chain probes).** Run against a freshly scanned job, 13 of 28 probes were rate-limited by the public RPC. The app correctly showed `INCOMPLETE: 13 RPC ERROR(S)` and refused to say "agree". That is the behaviour the earlier fix (rate limit is "unavailable", not "revert") was meant to give. The probes now pace themselves (350 ms, 1.5 s after an error). The check retries up to 3 times and passes only on a complete result. The final run passed on the first attempt.
- **F24 (inspector events).** The reference job is now older than the default 50,000-block lookback, so the page shows its state but no events. The page says so and offers **Scan 10 times further back**. Scanning a long range is slow on the public RPC (sequential 5,000-block calls). The check now sizes the lookback from the live head. It passed in the final run but depends on the public RPC; expect it to be slower or to fail when the RPC is rate-limiting.

The final run had 16 browser console errors, all HTTP 429 responses from the public RPC that the app retried. They are listed, not hidden.

## Not covered by the new work

Wallet signing was not exercised in a browser with a real wallet extension (none available in the test environment). It is covered by unit tests with a throwaway key, and the browser run checks that the button is disabled when no wallet is connected.


## Update 2026-12-27: interface redesign

The interface was redesigned (see `docs/INTERFACE-NOTES.md`) and the browser suite was updated to the new page names and controls, then re-run against a production build: **91 of 91 checks pass** (35 functional, 54 layout, mobile menu, console).

Added or changed checks: Overview cards and health, sidebar reaches nine pages, command palette (Ctrl+K, search, Enter, Escape), Settings (rename, backup download, cancelled and confirmed deletion), sidebar collapse and persistence, documentation search, the conformance matrix filter, and layout for the new Settings page. The deletion confirmations now use an in-app dialog instead of the browser's.

Defects found by the new run and fixed: a run-history comparison panel that scrolled sideways on phones (long rule and test names), a section header whose buttons did not wrap on phones, and an unreliable assertion in the sidebar test (the width animates). The console count is again dominated by HTTP 429 responses from the public RPC.

Unit and view tests: 116 pass (8 files).

## Update 2026-12-27 (second): loophole fixes

Added: implementation and ABI detection in the Contract Inspector, an upgrade check on the conformance matrix, a one-click "fetch the job this bundle names" in the Evidence Vault, and an optional custom Arc Testnet RPC in Settings. New browser checks: F34 (the matrix upgrade check reads the proxy and reports it unchanged), F35 (a plain-http custom RPC cannot be saved), and the Contract Inspector check now also expects the "Verified implementation" badge. The first run of these found one defect (the new matrix banner scrolled sideways on phones because of a 42-character address); it was fixed and the full suite re-run: **93 of 93 pass**. Unit and view tests: 122 pass (9 files). Fee-split checks on a fork: 18 of 18 (`docs/qa/fork-fees-results.json`), with the stand-in-token caveat in `docs/qa/CONFORMANCE-REPORT.md`.

## Update 2026-12-27 (third): adversarial corpus, plain English, MCP server

New: 33 adversarial scenarios (`src/engine/adversarial.ts`), a plain-English rule list in the Evaluator Studio (`src/engine/describe.ts`) and a read-only MCP server (`mcp/arcpilot-mcp.ts`). Running the adversarial corpus against the real evaluator found two wrong guesses of mine, not engine bugs: a declared hash with surrounding whitespace is trimmed and accepted (documented, X12), and a whitespace-only summary is already treated as missing (X44). The MCP server was tested at the protocol level by spawning it and exchanging JSON-RPC (initialize, tool list, evaluate with a tampered-evidence check, bad-input errors); it has not been tried with a real MCP client. Unit and view tests: 133 pass (12 files). Browser suite: **95 of 95 pass** (new: F36 runs all 33 adversarial scenarios, F37 checks the plain-English list).

## Update 2026-01-02: registry, Deployment Lab and new tabs

Added: Contract Deployment Lab, Deployment History, Registry/Coverage/Compare tabs, Failure debugger, Load demo workspace. Unit and view tests: see `bun run test` (17 files). Main browser suite: 111 of 111 pass (now including the two deployment pages in every viewport and theme, the demo workspace, the three new Studio tabs and the Failure debugger). Wallet-flow browser suite (`bun run qa:deploy`): 20 of 20 pass against a scripted wallet and a local fork.

Defects the browser run found and that were fixed: the Registry tab selected a freshly filtered array from the store on every render (React error 185, an endless update loop; it now selects the stored array and filters in a memo). A stale preview server briefly served the old bundle and reproduced the bug after the fix; the run is only trustworthy after restarting the server.

## Update 2026-01-02 (later): Evidence Vault files and reports, live wallet-flow run

- Evidence Vault: **Files** tab (missing, corrupted, ambiguous, unexpected file detection against a manifest), **Reports to share** tab (full verification report in JSON and Markdown; share-safe copy with addresses, values and explanations removed, listing its redactions). 12 new unit tests (`src/engine/__tests__/evidence-files-reports.test.ts`); unit and view tests now 200 in 18 files.
- Main browser suite: **113 of 113** pass, including a file check with one verified, one corrupted, one missing and one extra file, and both report downloads. (A check I wrote first clicked the wrong JSON button and failed; I fixed the test, not the app.)
- `bun run qa:deploy-live`: **19 of 19** pass on **live Arc Testnet** with a throwaway wallet and a scripted stand-in wallet (see `docs/qa/REGISTRY-LIVE-REPORT.md`). The three transactions were then checked independently with `cast`. This is not a test of any real wallet software.
