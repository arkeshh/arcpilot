# ERC-8183 conformance report

ERC-8183 is a **Draft** standard (checked at eips.ethereum.org on 2026-12-25). This report compares the draft text with the verified source of the Arc Testnet reference deployment and executes the real bytecode on a local fork. It does not claim that either side is wrong, and it does not change what the standard says.

## What was examined

- Draft text: https://eips.ethereum.org/EIPS/eip-8183
- Reference deployment: proxy `0x0747EEf0706327138c69792bF28Cd525089e4583` on Arc Testnet (chain 5042002), EIP-1967 implementation `0xa316fd02827242d537f84730f8a37d0ba5fd351a`, explorer-verified as `AgenticCommerce` (solc 0.8.28). Source read from the explorer; the file header says it follows the draft's reference implementation.
- Execution: `anvil --fork-url https://rpc.testnet.arc.io` (a local copy of testnet state). Synthetic impersonated accounts and a **zero budget**, so no token balances are needed. **Nothing was sent to Arc Testnet.** Reproduce with `bun run qa:fork`; raw results are in `docs/qa/fork-results.json`.

Each row lists the draft requirement, what the reference source does, what the fork run observed, the effect on ArcPilot and the compatibility behaviour ArcPilot adopts.

## The eight differences

| # | Draft requirement | Reference source | Observed on the fork | Effect on ArcPilot | Compatibility behaviour |
| --- | --- | --- | --- | --- | --- |
| D1 | `fund(jobId, expectedBudget, optParams)`; SHALL revert if `job.budget != expectedBudget` | `fund(jobId, optParams)` | `fund(uint256,bytes)` exists (contract error on a missing job); `fund(uint256,uint256,bytes)` reverts with no data (selector absent) | Wrong ABI profile cannot dispatch. The reference has no budget front-running guard | ABI profile selector in the Inspector and Conformance probes. Default is `arc-reference`. The model still applies the draft's `expectedBudget` check |
| D2 | `setProvider(jobId, provider, optParams?)` with hook forwarding | `setProvider(jobId, provider)`, no hook | 2-argument form exists; 3-argument form absent | Same as D1 | Same ABI profile |
| D3 | `setBudget`: client or provider | provider only | client reverts `Unauthorized()`, provider succeeds | The draft-based model predicts the client's call succeeds, the contract reverts | Model unchanged (it follows the draft). The on-chain probe reports this as a DIFFERENCE. Not hidden |
| D4 | `fund` SHALL revert on zero budget; `submit` only from Funded | `fund` accepts zero; `submit` allowed from Open when budget is zero | `fund` with budget 0 succeeds (Funded); `submit` from Open succeeds (Submitted) | Model predicts reverts, contract accepts | Model unchanged. Reported as DIFFERENCE by the probe. A user who funds a zero-budget job on the reference contract gets a Funded job |
| D5 | Silent on `submit` / `complete` / `reject` after `expiredAt`; anyone may `claimRefund` after expiry | No expiry check on `submit`, `complete`, `reject`; `fund` reverts at expiry; `claimRefund` open to anyone from expiry | `claimRefund` before expiry reverts `WrongStatus()`; `complete` and `submit` after expiry succeed; `fund` after expiry reverts; stranger `claimRefund` after expiry succeeds, job Expired | The draft is ambiguous. The model offers both readings | **Strict expiry** (default) blocks those calls after expiry. Turn it off to model the reference. With it off the model agreed with the contract on the two steps compared (`complete` and `submit` after expiry) |
| D6 | Not specified for unknown IDs | `getJob` returns a zeroed struct; writes revert `InvalidJob()` | `getJob(999999999)` returns client `0x0`; `complete` reverts `InvalidJob()` | Reading an unknown ID must not look like a real job | Inspector treats a zero client as "job does not exist" (covered by a UI test and F23) |
| D7 | Optional platform fee | `platformFeeBP`, `evaluatorFeeBP`, `EvaluatorFeePaid` event | Both fee getters are 0 on testnet; a zero-budget `complete` emits no `EvaluatorFeePaid` | Event is decoded; fee arithmetic is not modelled | **Partially verified only.** A payout with a non-zero budget and fee was not executed (no token balances on the fork). Marked as a limitation |
| D8 | `JobCreated(jobId, client, provider, evaluator, expiredAt)` | `JobCreated(..., expiredAt, hook)` | Emitted topic0 equals the hash of the 6-argument signature, not the 5-argument one | An indexer using the draft signature would miss these events | Both shapes are decoded; the log filter uses the indexed `jobId` topic, not topic0 |

Result of the run: 8 of 8 behaviours match the documented reference behaviour. 5 of the 8 (D1, D2, D3, D4, D8) differ from the draft text; D5, D6 and D7 are cases where the draft is silent or optional.

## Further differences found while reading the source

These were not on the original list of eight.

| # | Draft | Reference | Verification | Compatibility behaviour |
| --- | --- | --- | --- | --- |
| E1 | `createJob` reverts if `expiredAt` is not in the future | Requires `expiredAt > block.timestamp + 5 minutes` (`ExpiryTooShort`) | Fork S4: expiry in 60 s reverts `ExpiryTooShort()` | Stricter than the draft. The model uses the draft. Not modelled |
| E2 | Hook optional, address from the client | `createJob` reverts `HookNotWhitelisted()` for any non-zero hook that the admin has not whitelisted | Fork S4: an unlisted hook reverts | Not modelled |
| E3 | Hook `data` for `setBudget` is `abi.encode(amount, optParams)` | `abi.encode(msg.sender, amount, optParams)`; the same extra `msg.sender` first argument for `fund`, `submit`, `complete`, `reject` | **Source reading only. Not executed.** A hook written to the draft's encoding would decode these payloads wrongly | Hook behaviour is out of scope for ArcPilot; documented here |
| E4 | `reject` by client while Open | Same | Fork L3 | None |

## Lifecycle, authorization and duplicate settlement (fork)

| ID | Scenario | Result |
| --- | --- | --- |
| L1 | Open, `fund`, `submit`, `complete` by the right roles | Completed. Events: JobFunded, JobSubmitted, JobCompleted, PaymentReleased |
| L2 | Funded, evaluator `reject` | Rejected |
| L3 | Open, client `reject` | Rejected |
| S1 | stranger/client `submit`, `complete` while Funded, stranger/client `reject` | All revert (`Unauthorized()` or `WrongStatus()`); state stays Funded |
| S2 | After Completed: `complete` again, `fund`, `reject`, `claimRefund`, `submit` | All revert `WrongStatus()`; state stays Completed. No second settlement |
| S3 | `claimRefund` twice after expiry | Second call reverts; state stays Expired |
| S4 | `createJob` with expiry in 60 s / zero evaluator / unlisted hook | `ExpiryTooShort()` / `ZeroAddress()` / `HookNotWhitelisted()` |

In L1 the ArcPilot model disagreed with the contract because of D4 (the model rejects a zero-budget `fund`). That disagreement is recorded in the JSON as `modelAgrees: false`, not smoothed over.

## Model versus contract

`modelAgrees` in `fork-results.json` compares ArcPilot's local model (permissive expiry) with each contract result. It is true for D5, L2, L3, S1, S2, S3 and false for D3, D4 and L1. Those three are exactly the differences the model inherits from the draft text. The model was deliberately not edited to hide them.

## Limits of this evidence

- The fork copies testnet state at a moment in time. The proxy is upgradeable (UUPS), so the implementation can change; re-run `bun run qa:testnet` and `bun run qa:fork` before relying on any row.
- Zero-budget runs do not exercise token transfers, fee splits or `PaymentReleased` amounts.
- Hooks were not exercised.
- This is a behavioural comparison, not a security audit of the reference contract.


## Update 2026-12-26: reference-implementation model profile

The recommendation above ("a reference-implementation profile for the model") is now implemented. The Conformance view has a **Model** switch: *ERC-8183 draft text* (default, unchanged behaviour) or *Arc reference implementation*.

- The reference profile is a separate compact table (`referenceExpectation` in `src/engine/conformance.ts`) plus per-case overrides. It does not change the draft model.
- **Cross-check against the real contract:** `MODEL_PROFILE=arc-reference bun run qa:fork` compares the profile with the real reference bytecode on the fork. Result: the model agreed with the contract on all 9 executed comparisons (D3, D4, D5, L1, L2, L3, S1, S2, S3). With the draft model the same run shows 3 disagreements (D3, D4 and L1, all from the documented differences). Output: `docs/qa/fork-results-reference-profile.json`.
- **Unit tests** in `src/engine/__tests__/reference-profile.test.ts` restate the fork observations (client `setBudget` reverts, zero-budget `fund` succeeds, `submit` from Open with a zero budget succeeds, `complete`/`submit` after expiry succeed, `fund` after expiry reverts, `expectedBudget` is ignored) so the model cannot drift from them unnoticed.
- Three new conformance cases were added: submit from Open with a zero budget, fund after expiry, and client-only `setBudget`. The conformance matrix has 210 cases under both profiles.
- Not modelled: the 5-minute minimum expiry in `createJob`, hook whitelisting, hook payload encoding, fees. The Simulation Lab still uses the draft model.


## Update 2026-12-27: fee split on a fork, implementation drift

**Fees.** Both fees are 0 on the live deployment, so a fee split cannot be seen live. `bun run qa:fees` runs the reference bytecode on a local fork, impersonates the admin, sets a 2% platform fee and a 1% evaluator fee, and runs funded jobs. Result: 18 of 18 checks pass (`docs/qa/fork-fees-results.json`). Treasury, evaluator and provider payouts for a 1,000,000-unit budget were exactly 20,000, 10,000 and 970,000; `PaymentReleased` and `EvaluatorFeePaid` were emitted; budgets of 1, 99, 100, 101 and 12,345 all paid out sums equal to the budget (no dust lost or created); a funded `reject` and an expiry refund returned the full budget with no fee.

**Limit that matters.** anvil cannot execute Arc's native-USDC token (a transfer through it reverts on a plain fork). The script installs a standard 6-decimal ERC-20 (`contracts/test/MockUSDC.sol`, never deployed) at a synthetic address and points the fork's `paymentToken` slot at it. This verifies the escrow's fee arithmetic and settlement code, not Arc's USDC token behaviour, and not the live deployment.

**Implementation drift.** The proxy is upgradeable. The Contract Inspector reads the ERC-1967 slot and the running code and reports whether the implementation is `0xa316fd02827242d537f84730f8a37d0ba5fd351a` (the one these rows were checked against), and which `fund` ABI it exposes. The Conformance Center matrix has a read-only "Check for upgrade now" button.
