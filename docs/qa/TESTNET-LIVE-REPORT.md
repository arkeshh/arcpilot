# Live Arc Testnet lifecycle report

Date: 2026-12-27. Network: Arc Testnet (chain ID 5042002). Contract: `0x0747EEf0706327138c69792bF28Cd525089e4583` (the Arc reference ERC-8183 deployment, UUPS proxy). Payment token: `0x3600000000000000000000000000000000000000` (USDC, 6 decimals in the ERC-20 view).

The human owner approved this run in chat before any transaction was signed. No mainnet transaction was sent and no real funds were used. Three throwaway wallets were created for this run, funded from the Arc Studio testnet faucet. Their private keys stayed in a private file outside the repository and appear in no output. Each job used a 0.01 USDC budget.

Reproduce: `KEYS_FILE=<file with three keys> bun run scripts/qa/testnet-live.ts`, then `bun run scripts/qa/live-gas-reconcile.ts`. Raw results: `docs/qa/testnet-live-results.json`, `docs/qa/testnet-live-gas-reconciliation.json`, and the evidence bundle `docs/qa/live-evidence-job-197108.json`.

## Wallets

| Role | Address |
| --- | --- |
| client | `0x7fe12d8ad95b02666e181B1DEEcE933a05097115` |
| provider | `0xec42ccE58d797ea700255f365274CAEC417B1c5B` |
| evaluator | `0x55DE1D1fFB96dF7bC1A83fe8118D54792b94e16d` |

## Result

**39 of 41 checks passed. 2 failed, and both failures were a mistake in my test, not a contract problem** (see "The two failed checks"). 11 transactions were sent; all succeeded. 12 abuse and duplicate checks used `eth_call` and sent no transaction.

Independent confirmation made afterwards with a separate tool (`cast`): job 197108 is in state 3 (Completed), job 197109 is in state 5 (Expired), and the completion and refund transactions have receipt status true.

## Job 197108: completion path

create, set budget (provider), approve, fund, submit, complete. The deliverable was ArcPilot's sample API research report. The deliverable commitment stored onchain is its SHA-256. ArcPilot's evaluator ran the "API Research Report" template on it (all 7 checks passed) and the evidence bundle's `suggestedReason` was recorded as the reason in `complete`.

- Final state Completed. The provider received exactly the 0.01 USDC budget. The contract's escrow balance went up by 0.01 USDC on funding and returned to its starting value after completion. Fees are 0 on this deployment, so the fee split was NOT exercised.
- Events seen: JobCreated, BudgetSet, JobFunded, JobSubmitted, JobCompleted, PaymentReleased.
- The evaluator signed the evidence bundle. ArcPilot's comparison of the bundle with the chain passed all seven checks: chain, contract, job ID, verdict vs state, deliverable commitment, recorded reason, and evaluator signature.

## Job 197109: refund path

create (expiry 7 minutes ahead), set budget, approve, fund, wait for expiry, `claimRefund` called by the evaluator wallet (a third party, not the client). Final state Expired; events Refunded and JobExpired; the budget went back to the client. The contract's escrow balance ended where it started.

## Transactions

| # | Wallet | Step | Transaction | Block | Gas used | Events |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | client | createJob: ArcPilot live test 1: completion | [0x47137c60…23d582](https://explorer.testnet.arc.io/tx/0x47137c60f24cb1a79714735055a531872bc8173903aa5f39e248ed392023d582) | 79496389 | 202736 | JobCreated |
| 3 | provider | setBudget 0.01 USDC (provider) | [0xf995a577…a7aae2](https://explorer.testnet.arc.io/tx/0xf995a577ec56df4feee68384445588ae2782db3d43539ef370a7f259dea7aae2) | 79496398 | 82124 | BudgetSet |
| 4 | client | approve USDC | [0x27eea1aa…11ef12](https://explorer.testnet.arc.io/tx/0x27eea1aa8797b2921f321c1364d5633cca5cb5ef829c8dfff64950296211ef12) | 79496408 | 55426 | - |
| 6 | client | fund | [0xdc76643f…449cfb](https://explorer.testnet.arc.io/tx/0xdc76643fbb1dfea1b084ef0c446317291512999a35fbe796a8d1f39feb449cfb) | 79496418 | 96084 | JobFunded |
| 7 | provider | submit deliverable hash (sha256 of the report) | [0x57e12795…2f423b](https://explorer.testnet.arc.io/tx/0x57e1279507363496705daf14d07a3342bf58cbf5d6d62b87636475ab052f423b) | 79496427 | 41723 | JobSubmitted |
| 11 | evaluator | complete with the evidence reason | [0xdca674c4…2660a1](https://explorer.testnet.arc.io/tx/0xdca674c47c4913cf6ce3ab82ad8e17f4e05dc7463bff786c2b105dcc9a2660a1) | 79496437 | 87940 | JobCompleted, PaymentReleased |
| 16 | client | createJob: ArcPilot live test 2: refund | [0x110235a2…5861be](https://explorer.testnet.arc.io/tx/0x110235a2ca3273c3e4aaff06c718765ca8477770cc5a3bc439f2ba2d135861be) | 79496448 | 180552 | JobCreated |
| 17 | provider | setBudget 0.01 USDC (provider) | [0xa24d5417…f2cc28](https://explorer.testnet.arc.io/tx/0xa24d5417199a9541048230934cd0cb2c1b85a62b12fff5f26f8cbdb4a0f2cc28) | 79496457 | 82124 | BudgetSet |
| 18 | client | approve USDC | [0xa73ab51f…e24a03](https://explorer.testnet.arc.io/tx/0xa73ab51fc3a4c2ef5efd0925a8fbb7a3cdcfa51c0060d5d806c3400470e24a03) | 79496466 | 55426 | - |
| 19 | client | fund | [0xde602dbd…dabae2](https://explorer.testnet.arc.io/tx/0xde602dbd53a99510adbbbeac9a3a707fd023142a90b6c2c89b9112807cdabae2) | 79496476 | 96084 | JobFunded |
| 21 | evaluator | claimRefund by a third party after expiry | [0xbd4a47f5…7ecd4f](https://explorer.testnet.arc.io/tx/0xbd4a47f5aeead1cfdc85b20d9d8a5625af6d32dd96d228b77be5ac28137ecd4f) | 79497298 | 79220 | Refunded, JobExpired |

## Abuse and duplicate checks (eth_call, no transaction)

All were rejected by the contract, as expected.

| # | Caller | Attempt | Revert |
| --- | --- | --- | --- |
| 2 | client | setBudget by the client is rejected (reference: provider only) | Unauthorized() |
| 5 | provider | submit before funding is rejected (budget is not zero) | WrongStatus() |
| 8 | provider | complete by the provider is rejected | Unauthorized() |
| 9 | client | complete by the client is rejected | Unauthorized() |
| 10 | stranger | complete by an unrelated address is rejected | Unauthorized() |
| 12 | evaluator | second complete is rejected (duplicate settlement) | WrongStatus() |
| 13 | client | second fund is rejected | WrongStatus() |
| 14 | evaluator | reject after completion is rejected | WrongStatus() |
| 15 | client | claimRefund on a completed job is rejected | WrongStatus() |
| 20 | client | claimRefund before expiry is rejected | WrongStatus() |
| 22 | client | second claimRefund is rejected | WrongStatus() |
| 23 | evaluator | complete after refund is rejected | WrongStatus() |

Live confirmation of two differences from the draft: `setBudget` by the client is rejected (only the provider can call it), and `claimRefund` by a third party after expiry succeeds.

## The two failed checks

`J2-escrow` ("client paid the budget into escrow") and `J2-refund-amount` ("client got the budget back") failed. They compared the client's USDC balance before and after. On Arc, gas is paid in USDC from the same pool, so the client's balance also fell by the gas of its own transactions (observed -8301 atomic units on job 2). That is a flaw in how I wrote the checks, not a contract fault. I left the failures in the results file and did not edit them.

Reconciliation (`docs/qa/testnet-live-gas-reconciliation.json`), recomputed from the receipts: over the whole run the client's change, the provider's change and the evaluator's change each equal the budget movement minus that wallet's gas, within rounding (each transaction's 18-decimal cost is truncated to 6 decimals, so up to 1 unit per transaction can differ). For example the client observed -27158 against -27155 expected (-0.01 USDC budget on job 1, minus gas).

## What this run did not cover

- Fees: platform and evaluator fees are both 0 on this deployment, so fee splitting was not tested.
- Hooks: no hook was used (the zero address).
- Rejection path with funds (`reject` by the evaluator on a funded job) was not run on testnet; it was run on the local fork only, with a zero budget.
- Failed transactions were not sent for real: abuse checks used `eth_call`, which shows the revert but not any on-chain side effect of a failed transaction.
- One run on one day. It shows the contract behaved this way for these steps, not that it always will.
- The public Arc Testnet RPC was used throughout; there was no independent node.
