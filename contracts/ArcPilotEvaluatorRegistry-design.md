# ArcPilotEvaluatorRegistry: design

## 1. Metadata

- **Status:** Approved in principle (2026-12-29) with four refinements, all folded in below (sections 29 to 32). Implemented and tested. A test deployment by a throwaway wallet exists on Arc Testnet at `0x412b09179cadc78094e365596f365856d7e8b827` (2027-01-02).
- **Author:** ArcPilot (an independent community project, not affiliated with Arc or Circle).
- **Target chain:** Arc Testnet (chain ID 5042002) only. Never mainnet.
- **Language / toolchain:** Solidity 0.8.28, Foundry (matches `foundry.toml`: `evm_version = "cancun"`, optimizer 200 runs).
- **Deployment path (your choice):** the in-app Deployment Lab, where **your own wallet** signs in the browser. I will not deploy it for you and will not use any shared deployer wallet.
- **Review tracker:**
  - [x] Design (approved in principle by you, with the four refinements in sections 29 to 32)
  - [ ] Security (automated review of the source, plus tests; not an independent audit)
  - [ ] Ops, Data, Compliance: N/A (no funds, no personal data, no off-chain service)

## 2. Action items

- Refinement 1: deterministic canonicalization before SHA-256 (section 29).
- Refinement 2: reliable deployed-bytecode verification, not a bytecode hash comparison (section 30).
- Refinement 3: registry verification of chain ID, registry address, owner, config hash, version and deprecated status (section 31).
- Refinement 4: gas benchmarks and edge-case tests for version counts, storage and integer boundaries (section 32).
- Unchanged by request: permissionless, append-only, immutable, owner-controlled; no admin, proxy, pause or token functionality.

## 3. Goals and non-goals

**Goals**
1. Let anyone publish a numbered, append-only list of **versions** for an evaluator, each version holding a 32-byte **config hash** (ArcPilot uses SHA-256 of the canonical evaluator configuration) and an optional 32-byte **metadata hash**.
2. Give every published version an independently checkable reference: *address X registered hash H as version N of evaluator E in block B at time T*, readable by anyone from the chain, with no ArcPilot account or server.
3. Let the owner mark a version **deprecated** (one-way) without deleting or editing history.
4. Stay minimal: no funds, no admin, no upgrade path, no external calls.

**Non-goals**
- Storing evaluator rules, evidence files, deliverables or anything sensitive. Only hashes go on-chain.
- Proving **who wrote** a config, that it is **correct**, or that an evaluator is **trustworthy**. A registration proves only that an address registered a hash at a time.
- Moderation, curation, rate limiting, fees or token payments.
- Being an ERC-8183 contract or interacting with one.

## 4. Requirements

**Functional**
- F1. `publishVersion` creates the evaluator on first use and appends the next version number (1, 2, 3, ...).
- F2. A version's config hash can be looked up: `versionOf(evaluatorId, configHash)` returns the version number, or 0 if absent.
- F3. `deprecateVersion` flips a version's `deprecated` flag from false to true, once.
- F4. All reads are free and public.

**Security (each is a test)**
- S1. No address can publish into, or deprecate, an evaluator owned by another address.
- S2. A published version's `configHash`, `metadataHash`, `registeredAt` and number can never change.
- S3. A version can never be deleted and version numbers are never reused.
- S4. The same config hash cannot be registered twice in one evaluator.
- S5. A zero config hash is rejected.
- S6. The contract cannot receive native USDC (no `receive`, no `fallback`, no payable function) and holds no funds at rest.
- S7. No function makes an external call, so reentrancy has no surface.

## 5. Terminology and actors

- **Evaluator ID:** `keccak256(abi.encode(owner, salt))`. The `salt` is any `bytes32` the owner chooses (ArcPilot uses `keccak256` of its evaluator's local ID). Because the owner is inside the ID, **nobody can squat another address's evaluator name**.
- **Owner:** the address that first published into an ID. Ownership cannot be transferred.
- **Version:** one registered config hash under an evaluator, numbered from 1.
- **Config hash:** a 32-byte hash chosen by the publisher. The contract cannot verify what it hashes.

| Actor | On/off-chain | Trust | Can do |
| --- | --- | --- | --- |
| Publisher / owner | On-chain EOA or contract | Untrusted (assumed adversarial) | Publish into and deprecate within **their own** evaluators only |
| Reader / verifier | Anyone | Untrusted | Read everything |
| Deployer | One EOA | Trusted only at deploy time | Nothing after deployment: no privileges are stored |
| ArcPilot app | Off-chain | Not trusted by the contract | Calls the same public functions as anyone |

## 6. Language and runtime

- Solidity `0.8.28` (checked arithmetic by default), pinned in `foundry.toml`.
- Cancun EVM (Arc Testnet supports the project's Cancun target; the existing reference deployment was built for it).
- No base contracts and no libraries. The logic is a few storage writes, so OpenZeppelin would add code without adding safety.

## 7. Transaction and execution model

Every call is atomic. No function makes an external call, sends value or reads another contract, so there is no re-entry surface; checks-effects-interactions is trivially satisfied (checks, then effects, then events).

## 8. Chain standards and interfaces

None implemented. Arc specifics that matter:
- Arc's native gas asset is USDC. The contract holds no value and **rejects** any attempt to send it value (no payable entry point).
- No ERC-165, no ERC-20 or ERC-721 behaviour.

## 9. Architecture

```mermaid
sequenceDiagram
  participant O as Owner wallet
  participant R as ArcPilotEvaluatorRegistry
  participant V as Anyone (verifier)
  O->>R: publishVersion(salt, configHash, metadataHash)
  R-->>O: EvaluatorCreated (first time), VersionPublished(id, n, configHash)
  V->>R: versionOf(id, configHash) / getVersion(id, n)
  R-->>V: version, registeredAt, deprecated
  O->>R: deprecateVersion(salt, n, reasonHash)
  R-->>O: VersionDeprecated
```

**Flow of funds:** none. Resting-state invariant: the contract's balance is always 0 (no way to receive value; `selfdestruct` is not used, and a forced send by another contract's `selfdestruct` is the only way to add value and gives nobody any right to it).

**Dependencies:** none (no external contracts). Chain assumption: `block.timestamp` is the block time of Arc Testnet.

## 10. Contract design

**Roles:** none stored. Authority is derived: the ID of an evaluator contains its owner, and write functions derive the ID from `msg.sender`.

**Storage**

```solidity
struct Evaluator { address owner; uint64 createdAt; uint32 versionCount; }          // 1 slot
struct Version   { bytes32 configHash; bytes32 metadataHash; uint64 registeredAt; bool deprecated; } // 3 slots
mapping(bytes32 evaluatorId => Evaluator) private _evaluators;
mapping(bytes32 evaluatorId => mapping(uint32 version => Version)) private _versions;
mapping(bytes32 evaluatorId => mapping(bytes32 configHash => uint32 version)) private _versionByHash;
```

**Modifiers:** none (the checks are inline and explicit).

**Write functions**

| Signature | Caller | State change | Events | Reverts |
| --- | --- | --- | --- | --- |
| `publishVersion(bytes32 salt, bytes32 configHash, bytes32 metadataHash) returns (bytes32 evaluatorId, uint32 version)` | Anyone | Creates the evaluator if new (owner = `msg.sender`); appends version `versionCount + 1`; records `_versionByHash` | `EvaluatorCreated` (first time only), `VersionPublished` | `ZeroConfigHash`; `ConfigAlreadyRegistered(version)` |
| `deprecateVersion(bytes32 salt, uint32 version, bytes32 reasonHash)` | The owner (implied by the derived ID) | Sets `deprecated = true` | `VersionDeprecated` | `EvaluatorNotFound` (also what a non-owner gets, because their derived ID does not exist); `VersionNotFound`; `AlreadyDeprecated` |

**Read functions**

| Signature | Returns |
| --- | --- |
| `evaluatorIdFor(address owner, bytes32 salt) pure` | the ID |
| `getEvaluator(bytes32 evaluatorId)` | `owner, createdAt, versionCount` (owner = 0 if unknown) |
| `getVersion(bytes32 evaluatorId, uint32 version)` | `configHash, metadataHash, registeredAt, deprecated` (reverts `VersionNotFound` if absent) |
| `versionOf(bytes32 evaluatorId, bytes32 configHash)` | version number, or 0 |

**Events**

| Event | Params | When |
| --- | --- | --- |
| `EvaluatorCreated` | `bytes32 indexed evaluatorId, address indexed owner, bytes32 salt` | first publish for an ID |
| `VersionPublished` | `bytes32 indexed evaluatorId, uint32 indexed version, bytes32 indexed configHash, bytes32 metadataHash` | every publish |
| `VersionDeprecated` | `bytes32 indexed evaluatorId, uint32 indexed version, bytes32 reasonHash` | every deprecation |

**Errors:** `ZeroConfigHash()`, `ConfigAlreadyRegistered(uint32 version)`, `EvaluatorNotFound()`, `VersionNotFound()`, `AlreadyDeprecated()`, `VersionLimitReached()` (an evaluator already has `type(uint32).max` versions), `TimestampOutOfRange()` (`block.timestamp` does not fit in `uint64`, so the stored time can never silently truncate).

Evaluator ID: `keccak256(abi.encode(owner, salt))`. There is no `receive`, no `fallback`, no payable function, and no `selfdestruct`/`delegatecall`/external call anywhere.

The events are the monitoring contract: an indexer can rebuild the whole registry from them.

## 11. Specification tables

N/A. The contract does not implement a baseline specification.

## 12. Deployment and initialization

- No constructor and no initializer. Nothing is configured at deploy time, so there is no value that could be zero or wrong.
- Deployed by an ordinary contract-creation transaction from **your wallet**, through the in-app Deployment Lab. It checks the chain ID is 5042002 and shows an explicit confirmation step before your wallet is even asked.
- The deployer's address is not stored and gets no privileges.
- Deterministic (CREATE2) addressing: not used, because the registry is a single instance on one chain.

## 13. Upgradeability

None, by your choice: no proxy, no admin, no pause. **Migration story:** if a change is ever needed, a new contract is deployed at a new address and integrators re-point to it. Registrations in the old contract stay valid and readable forever, which is the point of a registry that cannot be edited. ArcPilot will show the address it is using, so nothing is hidden behind a stable address.

## 14. Key management and signing

No keys are held by the contract and there is no off-chain signature scheme (authority is `msg.sender`). The Deployment Lab never asks for, stores or transmits a private key or seed phrase; your wallet extension signs. Replay: a transaction is bound to its chain ID and nonce by the wallet, and the contract has no signed-message entry point.

## 15. Security considerations

| Vulnerability | Applicable? | Mitigation |
| --- | --- | --- |
| Reentrancy | No | No external calls anywhere |
| Access control | Yes | Write authority is derived from `msg.sender` through the evaluator ID; tests cover another address trying to publish or deprecate |
| Integer overflow/underflow | Checked | `versionCount` is `uint32` (4.29 billion versions per evaluator); overflow would revert. No `unchecked` blocks |
| Unchecked external call / return | No | No external calls |
| Fee-on-transfer / rebasing tokens | No | Holds no tokens |
| Signature replay | No | No signatures |
| Front-running / MEV | Low | A front-runner cannot take someone else's evaluator (the owner is in the ID) or block a hash (duplicates are only blocked inside one evaluator). A watcher can copy a hash into **their own** evaluator, with a later timestamp; the registry never claims uniqueness across owners |
| Flash-loan / price manipulation | No | No prices |
| Oracle manipulation | No | No oracle |
| Denial of service | Low | No loops over user data; every function is O(1) |
| Delegatecall / proxy safety | No | No delegatecall, no proxy |
| Timestamp dependence | Low | `block.timestamp` is recorded for reference only, never used in a decision |
| Approval persistence | No | No approvals |
| Centralization risk | None | No privileged role exists |
| Spam / storage bloat | Yes | Anyone can create unlimited evaluators. Cost is paid in gas by the spammer; the contract cannot prevent it. Readers filter by owner address |
| Misleading metadata | Yes | `metadataHash` is only a hash; nothing on-chain says what it means. Documented as a limitation |
| Forced native-value send | Yes | A `selfdestruct` from another contract can add value. The balance is never used, so there is nothing to attack |

## 16. Trust model and threat analysis

| Actor | Worst case if its key is compromised | Mitigation | Detection |
| --- | --- | --- | --- |
| Evaluator owner | An attacker publishes new versions or deprecates existing ones under that owner's evaluators | Nothing can be edited or deleted; prior versions stay. Owners can start a new salt under a new address | `VersionPublished` and `VersionDeprecated` events from the owner address |
| Deployer | None after deployment (no stored privilege) | N/A | N/A |

## 17. Emergency response and circuit breakers

There is **no pause and no rescue** (your choice: nothing to trust). Because the contract holds no funds, there is nothing to rescue. The only damage mode is misleading registrations; the response is off-chain (deprecate your own versions, publish under a new address, tell integrators). Consumers must verify an owner address they trust, never "any registration".

## 18. Failure scenarios

- **Publish reverts** (zero hash, duplicate hash): nothing changes, because the transaction is atomic.
- **Wallet rejects or the chain is wrong:** no transaction is sent. The Deployment Lab and the publish buttons check the chain ID first and show the rejection.
- **Deprecate by a stranger:** reverts `EvaluatorNotFound`, because their derived ID does not exist. This is deliberate and tested.
- **Partial execution:** impossible; there is a single transaction per call.

## 19. Priorities and tradeoffs

| Decision | Tradeoff | Rationale and rejected alternatives |
| --- | --- | --- |
| Owner inside the evaluator ID | Cannot rename or transfer an evaluator | Kills name squatting. Rejected: first-come global names (anyone could squat "api-research-report") |
| Contract assigns version numbers | Callers cannot choose numbers | Stops gaps and reuse. Rejected: caller-supplied numbers (race conditions, gaps) |
| Duplicate config hash rejected per evaluator | One extra storage write per publish | Makes `versionOf` a clean lookup and stops pointless duplicate versions. Rejected: allowing duplicates (ambiguous verification) |
| Deprecation is one-way | Cannot undo | Keeps history honest. Rejected: un-deprecate (lets an old state be rewritten) |
| `metadataHash` is optional and opaque | Meaning lives off-chain | Keeps storage and gas minimal. Rejected: on-chain strings (cost, and unsafe to put real content on-chain) |
| Immutable, no admin | A bug cannot be patched | Your choice, and a registry with an admin is a registry you must trust |
| No OpenZeppelin | Hand-written logic | The logic is a few lines; fewer lines is fewer places to be wrong. Tests are the safety net |

## 20. Testing strategy

- Foundry unit tests for every function and every revert; events asserted with `expectEmit`.
- Negative tests: another address publishing or deprecating, zero hash, duplicate hash, unknown version, double deprecation, version number and timestamp immutability, no way to send value (plain call, `call{value}`, payable-looking selectors).
- Fuzz tests: the evaluator ID is a function of (owner, salt) only; version numbers equal the number of successful publishes; `versionOf` is the inverse of `getVersion` for all published versions; two different owners with the same salt never collide.
- An invariant test: for any sequence of publishes and deprecations, `versionCount` equals the highest version number, and no recorded `configHash` changes.
- A gas report as an informational note, not a gate.
- Slither on the source; a thorough security review (automated, mine, not independent).
- Fork test of the real deployment flow and every function on an anvil fork of Arc Testnet before anything is offered for your wallet.
- Command: `forge test`.

## 21. Third-party libraries

None.

## 22. Monitoring and alerting

Not applicable as a service. For integrators: watch `VersionPublished` and `VersionDeprecated` for the owner addresses you trust.

## 23. Cross-functional stakeholders

You (design sign-off and the final wallet approval). No other reviewers apply.

## 24. Message encoding

N/A (not cross-chain).

## 25. Types and enums

The two structs above. The `Version` struct is returned field by field, so there is no ABI struct to decode.

## 26. Worked example

1. Your wallet calls `publishVersion(salt = keccak256("api-research-report"), configHash = 0x…sha256 of v1, metadataHash = 0x00…)`.
2. State: evaluator created with you as owner; version 1 stored; `_versionByHash[id][configHash] = 1`.
3. Events: `EvaluatorCreated`, `VersionPublished(id, 1, configHash, 0x00…)`.
4. A teammate later reads `versionOf(id, configHash)` and gets 1, plus `registeredAt` from `getVersion`.
5. You publish v2 (a new hash), then deprecate v1: `deprecateVersion(salt, 1, reasonHash)`. v1 stays readable with `deprecated = true`.

## 27. How ArcPilot will use it (build plan, after you confirm)

1. The contract, its tests, a fork run, a static-analysis pass and a security review.
2. The in-app **Contract Deployment Lab**: connect a wallet, verify chain 5042002, show the compiled bytecode hash and ABI, simulate the deploy, require your explicit confirmation, then your wallet signs. A deployment is recorded as successful only after a confirmed receipt with a contract address; the Lab shows the transaction hash, explorer links and the exact status (pending, confirmed, reverted, rejected, RPC error).
3. **Deployment History**: every deployment you make, with timestamps, address, hash, deployer and a re-check that the code at the address still matches the compiled bytecode. ABI and metadata export.
4. A **verification status** that says only what was checked: *bytecode matches ArcPilot's compiled artifact* (computed) and *source verified on the explorer* (read from the explorer when it answers, otherwise "unknown").
5. In the Evaluator Studio, optional **Register this version** and **Check against the registry** buttons using the same wallet flow.

## 28. Limitations to state plainly

- A registration proves an address registered a hash at a time. It does not prove authorship, correctness or trustworthiness.
- The registry is permissionless, so it can be spammed; always filter by an owner address you trust.
- It cannot be upgraded or paused.
- Testnet only. Nothing here is a statement about mainnet.
- The security review is mine; it is not an independent audit.

## 29. Canonicalization (refinement 1)

The registry stores a 32-byte hash, so what gets hashed must be byte-for-byte reproducible by anyone, in any language. ArcPilot defines **`arcpilot-canon/1`**.

**What is hashed (the semantic projection).** Not the whole configuration object, only the fields that change behaviour:

```json
{ "canonicalization": "arcpilot-canon/1", "kind": "evaluator-config",
  "id": "<config.id>", "version": <config.version>,
  "rules": [ { "id": "...", "type": "...", "version": 1, "label": "...", "config": { ... } } ] }
```

Left out on purpose: `name`, `description`, `createdAt`, `updatedAt`, `templateId` (they can change without changing what the evaluator does). Rule order is kept (it is part of the evaluator).

**Serialization** is the subset of RFC 8785 (JSON Canonicalization Scheme) that ArcPilot needs:

| Rule | Detail |
| --- | --- |
| Encoding | UTF-8, no byte order mark, no trailing newline |
| Whitespace | none |
| Object keys | sorted ascending by UTF-16 code units, at every depth; arrays keep their order |
| Strings | ECMAScript `JSON.stringify` escaping. **No Unicode normalization** (NFC/NFD are not applied): the hash binds the exact characters, so visually identical but differently normalized text hashes differently, deliberately |
| Numbers | finite only; ECMAScript number-to-string; `-0` becomes `0`; integers outside +/-(2^53 - 1) are **rejected** (they are not exactly representable) |
| `null` | kept. `undefined` object members are dropped; `undefined` inside an array is rejected |
| Rejected input | `NaN`, `Infinity`, `bigint`, functions, symbols, `Date`/`Map`/`Set`/class instances, lone UTF-16 surrogates (they cannot be encoded as UTF-8), nesting deeper than 64, output over 1 MB |

**Hash:** SHA-256 of the UTF-8 bytes, shown as lowercase hex and stored as `bytes32` (`0x` + 64 hex). SHA-256 is the hash ArcPilot already uses everywhere; the registry never recomputes it, so the registry needs no cryptography.

**Versioning.** The string `arcpilot-canon/1` is *inside* the hashed object, so a future `/2` can never produce a hash that collides with a `/1` hash, and a verifier can tell which rules to apply. Any change to the table above is a new version. The existing app hash (`hashConfig`, used in runs and evidence) is kept unchanged for stored data and is **not** the registry hash; the app will show both and label them.

**Metadata hash** (optional, may be `0x00..00`): SHA-256 of the same canonical form of
`{ "canonicalization": "arcpilot-canon/1", "kind": "evaluator-metadata", "evaluatorId": "<config.id>", "configVersion": n, "configHash": "<hex>", "ruleCount": n, "ruleTypes": [sorted unique] }`.
It lets a reader confirm which config a version claims to describe without putting any text on chain.

**Salt:** `keccak256(utf8("arcpilot.evaluator.v1:" + config.id))` (keccak because the EVM computes the evaluator ID with keccak).

**Test vectors.** Fixed inputs with expected hashes computed by an independent implementation (Python), checked in as unit tests; plus property tests (key order, whitespace and `undefined` do not change the hash; any rule change does).

## 30. Deployed-bytecode verification (refinement 2)

A plain comparison of `keccak256(code)` fails or misleads: the compiler appends a CBOR metadata trailer that depends on source paths and settings, contracts with `immutable` variables get values patched into the code, and linked libraries leave address placeholders. ArcPilot compares **structure, not a hash**:

1. **Artifact record.** The build step stores, from the Foundry output: `bytecode` (creation), `deployedBytecode` (runtime), `immutableReferences` (byte ranges patched at deploy), `linkReferences`, and the compiler `metadata` (solc version, `evmVersion`, optimizer on/off and runs, `bytecodeHash`/CBOR settings). A unit test fails if the stored artifact is out of step with the compiled one.
2. **Split the code.** Both the on-chain runtime and the artifact runtime are split into *executable part* and *metadata trailer*. The trailer length is the final two bytes (big-endian); the trailer is decoded as CBOR (solc version, IPFS/Swarm hash, experimental flag). A trailer that does not decode or whose length does not fit is a failed check, not a skipped one.
3. **Mask immutables.** The ranges in `immutableReferences` are zeroed in both, and the on-chain values read from them are reported. (`ArcPilotEvaluatorRegistry` has none, so the mask is empty; the code path exists so the verifier stays correct if that ever changes, and a test covers it with a synthetic artifact.) Any `linkReferences` make the verification report `cannot-verify` for that contract instead of guessing.
4. **Compare.**
   - executable parts identical (after masking) -> **code match**;
   - trailers compared separately: same solc version and same metadata hash -> **exact match**; same executable code but different metadata hash -> **same code, different compile inputs** (reported, not hidden); different solc version -> reported;
   - any executable difference -> **mismatch**, with the first differing offset.
5. **Compiler settings** cannot be read from deployed code. They are therefore verified in two other ways and labelled as such: (a) the recorded artifact metadata states the settings used, and (b) the **explorer's verification record** (compiler version, EVM version, optimizer runs) is read and compared with the artifact. If the explorer cannot be read (CORS, outage) the status is *unavailable*, never *verified*.
6. **Creation check (strongest).** For a deployment ArcPilot itself created, the transaction is fetched: `tx.input` must equal the artifact creation bytecode exactly (the constructor takes no arguments), the receipt status must be success and `receipt.contractAddress` must equal the recorded address.
7. **Other checks:** code is present (not an EOA, not self-destructed); the address is the one the receipt reports.

The result is a list of checks, each `pass`, `fail`, `info` or `unavailable`, with the evidence for it. Nothing is reported as "verified" without a passing code check.

## 31. Registry verification (refinement 3)

Given an expected record (chain ID, registry address, evaluator owner, salt or evaluator ID, config hash, version number), `verifyRegistration` runs every check below and reports each one separately:

| Check | Passes when |
| --- | --- |
| Chain ID | the app is configured for 5042002 **and** the RPC's `eth_chainId` returns 5042002 **and** (when a wallet is used) the wallet's chain is 5042002; a mismatch stops the verification before any contract call |
| Registry address | a valid address, with code present, and the section 30 code check passes (or is reported as unavailable, never assumed) |
| Evaluator owner | `getEvaluator(id).owner` equals the expected owner, and `evaluatorIdFor(owner, salt)` equals the evaluator ID (so the ID really belongs to that owner) |
| Config hash | `getVersion(id, version).configHash` equals the expected hash (after recomputing it with canonicalization v1 when a configuration is supplied) |
| Version number | `1 <= version <= versionCount`, and `versionOf(id, configHash)` returns that same version |
| Deprecated status | read from `getVersion`; a deprecated version is reported as **registered but deprecated**, never as simply valid |
| Time | `registeredAt` is shown with the block it was read at, so a stale read is visible |

Overall status is one of: **registered and current**, **registered but deprecated**, **not registered**, **mismatch** (something exists but differs, with which field), **unavailable** (RPC failure). A reading that fails is `unavailable`, not a negative result. What it proves is stated next to the result: that this owner registered this hash at that time, not who wrote the configuration or whether it is good.

## 32. Gas benchmarks and boundary tests (refinement 4)

**Gas** is measured, not estimated, with Foundry (`forge snapshot` and `--gas-report`) and again on a local fork of Arc Testnet; the numbers go in `docs/qa/REGISTRY-GAS.md`:

- first publish for a new evaluator, a second publish, the 10th, 100th and 1,000th version, and the last version before the limit: **publish cost must not grow with the version count** (the test asserts the cost is flat within a stated tolerance);
- deprecate, and each read function;
- the storage written per call (slot count) is asserted, so a future change that adds storage fails a test.

**Boundaries**

| Boundary | Test |
| --- | --- |
| Version counter | set `versionCount` to `type(uint32).max - 1` with `vm.store`; publishing gives `type(uint32).max`; the next publish reverts `VersionLimitReached`; nothing is written by the failing call |
| Version 0 and out-of-range | `getVersion(id, 0)`, `getVersion(id, count + 1)` and `getVersion(id, type(uint32).max)` revert `VersionNotFound`; `deprecateVersion` the same |
| Timestamps | `vm.warp(type(uint64).max)` publishes and stores that exact value; `vm.warp(uint256(type(uint64).max) + 1)` reverts `TimestampOutOfRange` |
| Hashes | `configHash = 0` reverts; `type(bytes32).max` works; `metadataHash = 0` works; the same hash twice in one evaluator reverts and the same hash in two evaluators works |
| Salts | `0`, `type(bytes32).max`, and a fuzzed salt all give distinct IDs per owner; the same salt from two owners gives two IDs |
| Many versions | 1,000 versions in one evaluator keep every earlier record unchanged (fuzzed and in a deterministic loop) |
| Invariants (Foundry invariant tests) | `versionCount` equals the number of successful publishes; every `versionOf` points at a version whose `configHash` matches; a deprecated version never becomes un-deprecated; no stored field of an existing version ever changes except `deprecated` going false to true |
| Access | a different address can never deprecate or add a version to someone else's evaluator (it derives a different ID); no function accepts value; the contract's balance stays 0; a direct send reverts |
