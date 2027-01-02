# ArcPilotEvaluatorRegistry: implementation and test report

Status: **implemented and tested locally; a test deployment by a throwaway wallet exists on Arc Testnet at `0x412b09179cadc78094e365596f365856d7e8b827`** (see `docs/qa/REGISTRY-LIVE-REPORT.md`; it was made through the app's Lab with a scripted stand-in wallet, not with real wallet software). The history below describes the state before that run: at the time of the local tests, no transaction had been sent to Arc Testnet.

Source: `contracts/ArcPilotEvaluatorRegistry.sol` (Solidity 0.8.28, cancun, optimizer 200 runs, no imports). Design: `contracts/ArcPilotEvaluatorRegistry-design.md`.

## What it is

A permissionless, append-only, immutable registry of evaluator version hashes. No admin, no owner role, no proxy, no pause, no token, no payable function, no `receive` or `fallback`, no external call, no assembly, no `selfdestruct`.

| Function | Who | Effect |
| --- | --- | --- |
| `publishVersion(salt, configHash, metadataHash)` | anyone | creates the caller's evaluator on first use, appends the next version (1, 2, ...) |
| `deprecateVersion(salt, version, reasonHash)` | the evaluator's owner (implied: the ID is derived from `msg.sender`) | one-way flag, emits an event |
| `evaluatorIdFor`, `getEvaluator`, `getVersion`, `versionOf` | anyone (views) | reads |

Evaluator ID = `keccak256(abi.encode(owner, salt))`, so no address can occupy another address's namespace. A registration proves only that an address registered a hash at a time. It does not prove who wrote the configuration or that it is good.

## Your four refinements

1. **Canonicalization** (`src/engine/canonical.ts`, `arcpilot-canon/1`): RFC 8785 subset, UTF-8, keys sorted by UTF-16 code units, no Unicode normalization, finite numbers only, unsafe integers and lone surrogates rejected, version string inside the hashed object. Five test vectors were produced by an independent Python implementation and match. 12 tests.
2. **Deployed-bytecode verification** (`src/chain/bytecode.ts`): not a hash comparison. It splits the CBOR metadata trailer from the executable code, masks `immutableReferences`, refuses `linkReferences`, compares executable code and metadata separately (exact, same code with different metadata, mismatch, cannot verify, no code), checks the creation transaction (`input`, recipient, status, address), and reads the explorer's verification record for compiler settings (unavailable is never reported as verified). 14 tests, plus the fork checks below.
3. **Registry verification** (`src/chain/registry.ts`): checks, and lists separately, the chain ID (record, RPC and wallet), the registry address and its code, the evaluator owner and ID, the config hash (recomputed when a configuration is given), the version number and range, the reverse index, and the deprecated status. A failed read is `unavailable`, never a negative result. 15 tests, plus the fork checks below.
4. **Gas and boundaries**: see below.

## Results

| Check | Result |
| --- | --- |
| Foundry suite (`forge test`) | **61 passed, 0 failed** (55 unit, fuzz, boundary, access, gas and storage tests; 6 invariant tests) |
| Coverage of the contract | **100%** lines (42/42), statements (49/49), branches (10/10), functions (6/6) |
| Security review, solidity rules (max) | no material findings |
| Security review, functional and adversary (max) | no material findings |
| Slither | no High or Medium; **2 Low "timestamp"** notes (a sanity bound against `type(uint64).max` and a version-range check; both are false positives, but this is my reading, not an independent one) |
| Arc Testnet fork (local, anvil) | **30 of 30 checks pass** (`docs/qa/registry-fork-results.json`) |
| ArcPilot unit and view tests (`vitest`) | **168 passed** in 15 files |
| Lint and typecheck | 0 errors, 0 warnings |
| Production build | succeeds |

Limits of those results:

- The invariant tests ran with reduced settings (128 runs, depth 100) because the default took about nine minutes.
- The fork is a **local** anvil fork of Arc Testnet. Nothing was sent to the live network.
- The fork loop published **200** versions (about one transaction per second on this sandbox). The **1,000**-version and `uint32.max` cases are exercised in Foundry; on the fork the counter boundary is reached with `anvil_setStorageAt` (count at `uint32.max - 1`, then `uint32.max`, then the next publish reverts `VersionLimitReached` and writes nothing).
- The `uint64` timestamp boundary is tested in Foundry only.
- The two reviews are automated, by the same side that wrote the tool. They are not an independent audit, and this report is not a security certification.

### Gas

| Operation | Foundry | Real EVM on the fork |
| --- | --- | --- |
| first publish (new evaluator) | 121,027 | 140,240 |
| second publish | 99,574 | 101,015 |
| 10th / 100th publish | 99,575 / 99,583 | 101,015 / 101,015 |
| 200th publish | n/a | 101,015 |
| 1,000th publish | 99,668 | not run on the fork |
| last version before the limit | 99,668 | not run on the fork |
| revert at the version limit | 5,866 | n/a |
| deprecate | 10,591 to 10,691 (warm slots) | 32,040 |
| deployment | 557,841 (runtime code 2,334 bytes, creation code 2,362 bytes) | n/a |

Publish cost is **flat**: within 0.1% from the 2nd to the 1,000th version in Foundry, and identical to the gas unit from the 2nd to the 200th on the fork. Storage written per call is asserted: a first or second publish writes 5 slots (1 evaluator, 3 version, 1 hash index); a deprecate writes 1; reads and failing calls write 0. The two columns differ because Foundry measured with `gasleft()` inside one test transaction (warm and dirty slots), whereas the fork column is the receipt's `gasUsed` of separate transactions; use the fork column as the realistic one.

## Boundary and edge cases covered

Version counter at `uint32.max - 1` and `uint32.max`; version 0, `count + 1` and `uint32.max` reads and deprecations; `block.timestamp` at `uint64.max` and `uint64.max + 1`; zero and maximal hashes and salts; zero metadata and reason hashes; a duplicate hash in one evaluator (reverts, even if deprecated) and the same hash in two evaluators (allowed); 1,000 versions in one evaluator with every earlier record unchanged; a deprecation changes only the flag; another address cannot deprecate or extend someone else's evaluator; the balance stays 0; a direct send and any call with value revert; a forced send (`selfdestruct` from elsewhere) changes nothing.

## What remains

- **The Contract Deployment Lab and Deployment History are not built.** The lab is where your wallet would show a confirmation and sign the deployment, so there is nothing to approve yet.
- The optional buttons in Evaluator Studio ("register this version", "check against the registry") are not built.
- The explorer-verification lookup in `bytecode.ts` is unit-tested with fake responses; it has not been run against the live explorer from a browser (CORS may block it, in which case it reports "unavailable").
- None of the other upgrades in your brief (Demo Workspace, Evaluator Playground, Failure Debugger, coverage insights, evidence report upgrades, shareable reports, the new navigation) has been started.
- Nothing from this work is committed to GitHub.

## How the deployment will work (once the lab exists)

1. Connect a wallet in the lab. It checks the wallet's chain is 5042002 and offers to switch.
2. It shows the network, the contract name, the creation bytecode size and hash, the compiler settings and the estimated gas.
3. You press **Deploy**. Your wallet asks you to confirm. Nothing is sent before that, and ArcPilot never sees a key.
4. The lab waits for the receipt. Only a **successful receipt with a contract address** is recorded as a deployment.
5. It then verifies the code at that address (section 30 of the design) and stores the address, hash, block, time and verification result in Deployment History, with ABI and metadata export.

## Deployment Lab, Deployment History and the Registry tab

Built after the contract and verification code, and described in `docs/DEPLOYMENT-LAB.md`. In short: the Lab deploys only from your wallet, only to chain 5042002 (the RPC and the wallet must both report it), only after a confirmation dialog and your wallet's own approval, and records a deployment only from a successful receipt that names a contract address. Evaluator Studio gained Registry (check, register, deprecate), Coverage, and Compare tabs.

Browser test with a **scripted stand-in wallet on a local fork** (`bun run qa:deploy`): 20 of 20 checks pass. It covers: connecting through the wallet modal; pre-flight; cancelling the dialog sends nothing; a wallet refusal is reported as "declined" and records nothing; approval sends exactly one contract-creation transaction; success appears only after a confirmed receipt; the verification lists an exact code match and a creation-transaction match; the history entry and its explorer links; re-verifying; refusing to track an ordinary address; publishing a version (one transaction), reading "Registered and current", the Register button disabling for a duplicate, deprecating, and both transactions in the history.

One real defect was found by that run and fixed: the Registry tab selected a freshly filtered array from the store on every render, which React reports as an endless update loop (error 185). It now selects the stored array and filters in a memo. A unit test now renders both wallet-facing pages. (The same run briefly failed again because a stale preview server still served the old bundle; the server was restarted.)

Not tested: a real wallet extension, a live Arc Testnet deployment, and the explorer verification lookup against the live explorer.
