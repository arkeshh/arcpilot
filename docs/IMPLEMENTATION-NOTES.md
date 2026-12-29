# ArcPilot implementation notes

ERC-8183 is a draft standard and implementations differ. This file records what was verified, from where, and what remains uncertain.

## Sources read

- ERC-8183 draft text: https://eips.ethereum.org/EIPS/eip-8183 (state machine, core functions, hooks, events).
- Arc Testnet reference deployment, read from the Arc Testnet explorer (https://explorer.testnet.arc.io):
  - Proxy `0x0747EEf0706327138c69792bF28Cd525089e4583` is an ERC-1967 proxy.
  - Its implementation (read from the EIP-1967 storage slot) is a verified `AgenticCommerce` contract at `0xa316fd02827242d537f84730f8a37d0ba5fd351a`.
  - The proxy is upgradeable, so its behaviour can change. Re-check the address in Arc's docs before relying on it.

## Differences between the draft text and the reference implementation

| Topic | Draft text | Reference implementation |
|---|---|---|
| `fund` | `fund(jobId, expectedBudget, optParams)`, reverts on budget mismatch | `fund(jobId, optParams)`, no expected-budget guard |
| `setProvider` | takes `optParams`, hookable | `setProvider(jobId, provider)`, no hook |
| `setBudget` caller | client or provider | provider only |
| Zero budget | `fund` reverts | `fund` accepts it; `submit` allowed from Open when budget is zero |
| After `expiredAt` | silent on submit/complete/reject | no expiry check on those; `fund` reverts; `claimRefund` open to anyone |
| Unknown job ID | not specified | `getJob` returns a zeroed struct; writes revert `InvalidJob` |
| Fees | optional platform fee | platform and evaluator fees, `EvaluatorFeePaid` event, hook whitelist |
| `JobCreated` | no `hook` argument in the event list | includes `hook` (different topic hash) |

ArcPilot handles this with two ABI profiles in the on-chain probe (`arc-reference`, `spec-draft`), a strict/permissive expiry switch in the local model, and by decoding both `JobCreated` shapes.

## What is verified and what is not

- The local state machine (`src/engine/jobMachine.ts`) models the draft text. Its conformance matrix (`src/engine/conformance.ts`) is written from a separate compact table, not generated from the model.
- The on-chain probe runs `eth_call` from each role address and compares the result with the model. It cannot see token balances, allowances, hooks or access-control state, so a difference is a lead to investigate, not a verdict.
- Evidence integrity hashes (SHA-256 over canonical JSON) prove the bundle bytes did not change. Bundles are unsigned: they prove neither authorship nor correctness of the deliverable.
- Event scans start from the chain head minus a configurable lookback and never from block 0. Events older than the lookback are not shown.
- RPC limits for `eth_getLogs` ranges were not measured. The scanner halves its chunk size when a range is rejected and reports what it skipped.

## Not built

ERC-8004 reputation writes, x402 pricing, signed evidence, a hosted backend. They are listed as ideas in the in-app docs.

## Release-readiness review (2026-12-25)

Full results are in `docs/qa/`. Summary of what changed implementation notes:

- The eight differences above were **reproduced by running the real reference bytecode on a local anvil fork** (`bun run qa:fork`), not only read from source. All eight behaviours matched the notes. The conformance report lists the exact draft requirement, the source, the observation, the effect on ArcPilot and the compatibility behaviour for each.
- Three more differences were found: `createJob` requires an expiry more than 5 minutes ahead; a non-zero hook must be whitelisted by the admin; hook `data` payloads carry an extra leading `msg.sender` compared with the draft's encoding. The first two were executed on the fork; the hook encoding is from source reading only.
- Where the local model (which follows the draft) disagrees with the reference contract (`setBudget` by the client, `fund` with a zero budget), the model was deliberately **not** changed. The on-chain probe reports the difference.
- Changes made as a result of QA and the security review:
  - JSON Schema rules refuse `pattern`, `patternProperties`, `uniqueItems`, `$async`, `$dynamicRef` and any non-local `$ref`.
  - Imports above 2,000,000 characters are refused; evidence `runId` is restricted to a safe character set; saved state is validated on load.
  - RPC reads retry on rate limits. A probe that fails for transport reasons is "unavailable", never a "revert", and the summary says INCOMPLETE.
  - The probe verdict is withheld until all probes finish, and a notice explains that a finished job gives a weak comparison.
  - Single-column grids shrink below their widest child, fixing sideways scrolling on phones.
  - `.gitignore` added.
  - `scripts/compass-deploy*.ts` (Arc Studio template files that need a package only present inside Arc Studio) are excluded from lint and typecheck so a clean checkout passes `bun run check`.
- Real transactions on Arc Testnet were run on 2026-12-27 (completion and refund, 0.01 USDC each): `docs/qa/TESTNET-LIVE-REPORT.md`. Still not verified: fee splits (both fees are 0 on this deployment) and hooks.
