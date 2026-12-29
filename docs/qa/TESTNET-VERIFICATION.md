# Arc Testnet integration verification

Date: 2026-12-25, updated 2026-12-27. **Update:** the live lifecycle that was blocked on 2026-12-25 was run on 2026-12-27 with the owner's approval. Its transactions and results are in `docs/qa/TESTNET-LIVE-REPORT.md`. The rest of this file is the original 2026-12-25 review, in which no transaction was sent to Arc Testnet. Everything below is either a read of live testnet state or an execution on a local fork.

## 1. Live testnet reads (`bun run qa:testnet`)

Read-only: `eth_chainId`, `eth_blockNumber`, `eth_getCode`, `eth_getStorageAt`, `eth_call`, `eth_getLogs`, plus the explorer's contract API. Raw output: `docs/qa/testnet-read-results.json`.

| ID | Check | Result | Evidence |
| --- | --- | --- | --- |
| T1 | Chain ID matches the registry | PASS | `eth_chainId` = 5042002, RPC `https://rpc.testnet.arc.io` (from `src/onchain-facts.ts`) |
| T2 | RPC reachable | PASS | Head block 79,239,531 at the time of the run |
| T3 | Proxy has bytecode | PASS | 212 bytes (an EIP-1967 proxy), codehash `0x6fbb70f3...5d13` |
| T4 | Implementation has bytecode | PASS | EIP-1967 slot points to `0xa316fd02827242d537f84730f8a37d0ba5fd351a`, 21,560 bytes |
| T5 | Implementation verified on the explorer | PASS | Name `AgenticCommerce`, compiler v0.8.28 |
| T6 | ABI compatibility: expected selectors present | PASS | 11 of 11 selectors found in the implementation bytecode (`createJob`, `setProvider(uint256,address)`, `setBudget`, `fund(uint256,bytes)`, `submit`, `complete`, `reject`, `claimRefund`, `getJob`, `jobCounter`, `paymentToken`) |
| T7 | ABI: draft-only signatures absent | PASS | `fund(uint256,uint256,bytes)` and `setProvider(uint256,address,bytes)` not present |
| T8 | `jobCounter` readable | PASS | 196,940 at the time of the run |
| T9 | Recent jobs decode and states agree with events | PASS | 12 jobs had their full event history in range; 0 inconsistent; all 12 were Completed. An earlier run of this check skipped 2 jobs because the RPC rate-limited the head-block read; that read now retries, and this run completed all 12 |

Selector presence in bytecode is a heuristic (a 4-byte value could occur inside other code). T6 and T7 are corroborated by the fork run (D1, D2), which shows the 2-argument forms dispatch and the draft forms do not.

Weak spots: T9 only saw Completed jobs, so Funded, Submitted, Rejected and Expired decoding against live data is not covered by this run (those states are covered on the fork). The implementation is upgradeable; this is a point-in-time result.

## 2. Authorized lifecycle operations (local fork, `bun run qa:fork`)

Executed against the real reference bytecode on `anvil --fork-url https://rpc.testnet.arc.io`, with synthetic impersonated accounts and a zero budget. These are **not** testnet transactions.

| Step | Result |
| --- | --- |
| Create job (client, provider, evaluator, 1 h expiry) | job created, events JobCreated |
| fund (client) | Funded, JobFunded |
| submit (provider) | Submitted, JobSubmitted |
| complete (evaluator) | Completed, JobCompleted and PaymentReleased |
| Funded then reject (evaluator) | Rejected, JobRejected |
| Open then reject (client) | Rejected |
| Funded, time passes, claimRefund by a stranger | Expired, JobExpired; claimRefund before expiry reverts `WrongStatus()` |
| Unauthorized calls (stranger submit, client submit, stranger reject, client reject while Funded, complete while Funded) | all revert, state unchanged |
| Duplicate operations after Completed (complete, fund, reject, claimRefund, submit) | all revert `WrongStatus()`; second `claimRefund` reverts |
| Unknown job ID | reads return an empty record; writes revert `InvalidJob()` |

15 of 15 behaviours matched the documented reference behaviour (details in `CONFORMANCE-REPORT.md`).

## 3. What was NOT verified (BLOCKED)

| Item | Status | Reason |
| --- | --- | --- |
| Real lifecycle transactions on Arc Testnet (create, fund, submit, complete, refund) | **Done on 2026-12-27, see TESTNET-LIVE-REPORT.md** (originally BLOCKED) | Needed a funded wallet to sign. You asked for explicit approval before any signing or write, and none was given. ArcPilot itself never signs |
| Non-zero budget payouts and USDC balance changes | **Done on 2026-12-27** (0.01 USDC, see TESTNET-LIVE-REPORT.md). Fee splits remain unverified because both fees are 0 |  Needs real testnet USDC balances. The fork has none, and USDC on Arc is also the gas token |
| Hook behaviour | Not tested | Out of scope |
| Funded, Submitted, Rejected and Expired jobs on live testnet data | Not covered live | Only Completed jobs were found among the sampled recent jobs |

To close the first two, approve a plan such as: create a throwaway test wallet in the sandbox, fund it with `faucet_drip` on ARC-TESTNET, run create, fund, submit, complete and a refund path with a small test budget, and record each transaction hash and the before/after USDC balances in this file.

## 4. Environment

Project RPC handling: the app reads the public testnet RPC from `onchain-facts`; it does not use the sandbox's private RPC proxy. The public RPC returned HTTP 429 under bursts of calls; the app retries and reports unavailable results rather than guessing.
