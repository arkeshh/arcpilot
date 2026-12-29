# ArcPilot security review

Date: 2026-12-25. This is an internal threat-modelling and adversarial-testing exercise by the same team that built the tool. **It is not a security certification, not an independent audit, and not a statement that ArcPilot is secure.** Evidence is in the tests named below (`src/engine/__tests__/security.test.ts`, `src/store/__tests__/store.test.ts`, `scripts/qa/fork-conformance.ts`).

## Scope and trust model

ArcPilot is a static single-page app plus a CLI. It has no backend, no accounts, no keys and sends no transactions. Its inputs are: evaluator configurations (written by the person using the tool), deliverables and metadata (written by an **untrusted provider**), imported files and pasted JSON (untrusted), and RPC responses (trusted only as far as the chosen RPC is honest).

Assets worth protecting: the user's browser session and CPU time, the integrity of what the tool reports (a wrong "PASS" is the worst failure), and any secrets in the developer's environment.

## Findings

Severity is my own estimate: High, Medium, Low, Info.

### Fixed in this review

| ID | Severity | Finding | Fix | Evidence |
| --- | --- | --- | --- | --- |
| S-1 | Medium | A JSON Schema rule could use `pattern`, `patternProperties` or `uniqueItems`. Applied to an attacker-chosen deliverable these allow catastrophic regex backtracking or quadratic work and can freeze the tab or CLI | Those keywords (and `$async`, `$dynamicRef`) are rejected when the config is validated | tests "blocks regex and quadratic keywords", "a catastrophic-backtracking pattern cannot be configured" |
| S-2 | Medium | The remote-`$ref` guard only inspected the top level of a schema | Recursive check: only local `#` references are allowed. Ajv has no loader configured, and a test confirms `fetch` is never called | test "never fetches a remote schema, even nested" |
| S-3 | Medium | An RPC rate-limit (HTTP 429) during an on-chain probe was reported as a contract "revert". That could make a real divergence look like agreement | Only genuine EVM reverts count as contract answers; transport errors are "unavailable", retried, and the summary says INCOMPLETE | 3 tests in "probeAction classifies RPC failures"; QA defect Q3 |
| S-4 | Low | A very large pasted or imported file would be passed to `JSON.parse` | 2,000,000 character cap before parsing | test "refuses oversized imports" |
| S-5 | Low | An imported evidence bundle's `runId` is used in a download filename | `runId` restricted to `[A-Za-z0-9_.-]{1,64}` | test "rejects unsafe run IDs" |
| S-6 | Low | Corrupted or hand-edited localStorage could crash the app on load | Saved state is validated field by field; bad fields fall back to defaults | 7 store tests |
| S-7 | Low | The job read had no retry for transient RPC errors | Bounded retry with back-off on rate limits and timeouts, none on deterministic errors | tests "retries a transient rate-limit error", "does not retry a deterministic failure" |
| S-8 | Low | The repository had **no `.gitignore`**, so `.env`, `node_modules` and recovery files could be committed | `.gitignore` added (`.env`, `.env.*`, `.circle/`, `recovery_file*`, build output, logs) | file present; fresh checkout run |
| S-9 | Medium | The deliverable-size cap existed but was untested; deeply nested JSON was untested | Tests added: a 2 MB array is rejected without parsing; 100,000-deep nesting is rejected without crashing | tests in "denial of service guards" |

### Open (not fixed)

| ID | Severity | Finding | Why it is open | Recommended action |
| --- | --- | --- | --- | --- |
| R-1 | High for unsigned bundles; partly mitigated (2026-12-26) | Evidence bundles are **unsigned**. Anyone can edit a bundle consistently (change checks and verdict) and recompute the hash; it verifies. The tool catches a forged verdict whose checks disagree, and any edit that does not recompute the hash, but it cannot say who produced a bundle | A signature needs a key and a trust decision (EIP-712 by the evaluator address) that is a feature, not a fix | Update 2026-12-26: optional EIP-191 signatures were added, verified offline, and compared with the job's onchain evaluator in the Evidence view. Unsigned bundles remain forgeable, and a valid signature from any key is still "valid" until compared with a job. Never treat an unsigned bundle as proof of who evaluated. Pinned by tests "KNOWN LIMITATION" (two of them) |
| R-2 | Medium; mitigated for inspected jobs (2026-12-26) | A bundle names a `jobId`, chain and contract but ArcPilot does not check them against the chain, so a valid bundle can be attached to a different job. There is no nonce or replay binding | Binding needs the on-chain `reason` hash flow or signatures | Update 2026-12-26: the Evidence view now compares chain, contract, job ID, state, deliverable commitment, recorded reason and evaluator with an inspected job (pure function with tests). It is manual, not automatic. Still advisable: pass the integrity hash as the `reason` of `complete`/`reject` |
| R-3 | Medium | Evaluator authorization and duplicate settlement are enforced by the **contract**, not ArcPilot (which never sends transactions). The reference contract was verified to enforce them (fork S1, S2, S3) | Out of ArcPilot's control | Re-verify with `bun run qa:fork` against any other deployment before trusting it |
| R-4 | Low | The JSON Schema engine (Ajv) compiles schemas to code with `new Function`. No user JavaScript is run, but a host that forbids `unsafe-eval` in its Content-Security-Policy will break that rule type | Inherent to the library | If a strict CSP is required, pre-compile schemas or drop `json_schema` |
| R-5 | Low | 39 dependency advisories from `bun audit` (18 high, 15 moderate, 6 low). All sit in transitive dependencies of the pre-installed Circle and wallet SDKs (undici, ws, toml, grpc, stream-json, es-toolkit, decode-uri-component, uuid, elliptic, a nested zod). ArcPilot's own direct dependencies (zod 4.6.7, ajv, viem) are not listed. None of those packages except `elliptic` (low) appears in the production bundle (searched `dist/`) | They arrive with the Arc Studio template, not with ArcPilot's code | Remove unused Circle SDKs from `package.json` in a standalone fork, then re-run `bun audit` |
| R-6 | Low | The user can point the Inspector at a custom RPC URL. A hostile RPC can return false chain data | Normal for any RPC client | The default is the registry RPC; custom RPC use is explicit. Consider showing the RPC host next to every result |
| R-7 | Low | No Content-Security-Policy or other security headers are configured | Hosting-dependent | See `docs/DEPLOYMENT.md` |
| R-8 | Info | localStorage is unencrypted. It holds evaluators, test runs and evidence, no secrets | By design | Do not paste secrets into deliverables or metadata |
| R-9 | Info | The public Arc Testnet RPC rate-limits. Heavy use (28 probes plus event scans) triggers 429s that the app retries | External | Use your own RPC for heavy use |

## Threat-by-threat notes

- **Evaluator authorization.** Not enforced in ArcPilot (no writes). In the local model it is an address comparison. On the reference contract: stranger and client calls to `submit` and `reject`, and any `complete` outside Submitted, revert and leave state unchanged (S1).
- **Replay protection / duplicate settlement.** On the contract: after Completed, a second `complete`, `fund`, `reject`, `claimRefund` and `submit` all revert (S2); a second `claimRefund` reverts (S3). In ArcPilot: a bundle can be imported twice (it gets two list entries); there is no replay protection for bundles (R-2).
- **Evidence tampering.** Editing any of 5 covered fields, or deleting a check, fails integrity. A forged verdict with a recomputed hash fails the consistency check. A fully consistent forgery passes (R-1).
- **Malicious uploads.** Size capped; schema validated with Zod before use; `runId` restricted; prototype-pollution keys (`__proto__`, `constructor`) in a deliverable do not pollute `Object.prototype` (test); path lookups never read inherited properties.
- **Input validation.** Unknown or prototype-named rule types and unknown operators are rejected at config validation.
- **Arbitrary code execution.** The rule engine is a fixed set of 10 checkers; configuration is data. No `eval`, no user-supplied code. Ajv's code generation is the only dynamic code and it is fed a validated schema (R-4). Untrusted text (job descriptions from the chain, deliverables) is rendered as text by React; a test confirms markup is not interpreted.
- **Key exposure.** ArcPilot handles no keys. Searched `src/` and `cli/` for private-key, mnemonic and `process.env` use: none. `.env` values (names: `RPC_PROXY_*` and one test variable) were checked against the production bundle: the proxy token is not present. (The proxy base-URL value matched a public Arc Studio origin string used by the share helper, not a secret.) The QA scripts use synthetic, impersonated fork accounts and no real keys.
- **RPC and transaction failures.** Rate limits and timeouts are retried and surfaced as "unavailable" or INCOMPLETE rather than as contract results (S-3, S-7). Event scans halve their range on failure and report the stopping point. There are no transactions to fail.
- **Denial of service.** Size caps, blocked backtracking keywords, safe handling of deep nesting (S-1, S-4, S-9). Not load tested.

## Not done

- No external audit, no fuzzing campaign, no penetration test, no review of the third-party libraries themselves.
- No testing against a hostile RPC server.
- The reference contract's own security was not audited; only its behaviour was compared.

## Verdict on release

No unresolved Critical or High finding blocks a **public testnet demo** of a read-only tool, provided the demo text keeps the R-1 and R-2 limits visible (the in-app Docs already do). R-1 means the evidence feature must not be presented as proof of authorship.


## Update 2026-12-27

- **R-2 (evidence not bound to chain)** is further mitigated: the Evidence Vault can fetch the job a bundle names and compare it in one click. It remains an explicit action, and sample bundles name no chain.
- **New surface: custom RPC (Settings).** Only https URLs (and http for localhost) are accepted, and a saved value that fails that test is dropped on load. Risks that remain by design: a URL containing a provider key is stored unencrypted in the browser's local storage, and a custom RPC can return false chain data. The setting applies to Arc Testnet only. Severity: Low, user-initiated.
- **New surface: implementation check.** Read-only (`eth_getStorageAt`, `eth_getCode`). A wrong or hostile RPC can misreport the implementation, like any other chain read; the badge is a warning aid, not proof.
