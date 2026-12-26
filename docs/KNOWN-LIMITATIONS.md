# Known limitations

ArcPilot is a developer test bench for a **draft** standard. Read this before relying on a result.

## What a PASS means

- A deterministic check passing says the deliverable matched the configured rules. It does not say the content is true, complete or good.
- A local simulation passing says the evaluator and ArcPilot's model of the job lifecycle behaved as the test expected. It does not say any deployed contract is correct or secure.
- A matching SHA-256 proves the bytes are unchanged. It does not prove who created them.

## Evidence

- Signing a bundle is **optional**. An unsigned bundle can be forged consistently by anyone, who recomputes the hash, and it will verify. A signature proves control of one key, not who owns it; it is only tied to a job when you compare the bundle with the inspected job and the signer equals that job's evaluator address. Signing in the app needs a wallet extension and was only unit-tested with a throwaway key, not with a real wallet (security finding R-1).
- The comparison with an onchain job needs a job inspected in the Job Inspector first, and an old job needs a long event lookback. Deliverable commitments are compared as `0x` plus the SHA-256; a contract that stores another hash function (keccak256, a CID) shows UNCONFIRMED, not a mismatch.
- A bundle is not bound to the chain: ArcPilot does not check its job ID, contract or deliverable hash against on-chain data (R-2).

## Standard and contract

- ERC-8183 is a draft. The Arc Testnet reference deployment differs from the draft in at least 11 places (`docs/qa/CONFORMANCE-REPORT.md`). The local model follows the **draft**, so it disagrees with the reference contract on `setBudget` callers and zero-budget funding. Both are reported as differences, not hidden.
- Expiry handling is ambiguous in the draft. "Strict expiry" is ArcPilot's choice; turn it off to model the reference contract.
- Fees, token transfers, `PaymentReleased` amounts and hooks are not modelled.
- The reference proxy is upgradeable. Verification results are point-in-time.
- Only the reference ABI shapes (and the draft's `fund` and `setProvider` variants) are known. Other implementations may differ and will show as "layout not recognised" or as probe differences.

## On-chain features

- Read-only. ArcPilot never signs or sends transactions, and the wallet button does not change that.
- Event scans cover the last N blocks (default lookback chosen in the form), never from block 0. Older events are not shown.
- The public Arc Testnet RPC rate-limits. Heavy use will show retries or "unavailable" results, and the on-chain probe will say INCOMPLETE rather than guess. A job older than the event lookback shows its state without history until you scan further back, which is slow on the public RPC.
- The Simulation Lab always uses the draft model. The Arc reference profile is available in Conformance only.
- Probing a job that is already Completed, Rejected or Expired is a weak comparison (everything reverts).
- Mainnet is not supported or tested.

## Evaluator rules

- JSON Schema `pattern`, `patternProperties` and `uniqueItems` are refused, because untrusted deliverables could use them to stall the evaluator.
- Deliverables above 1 MB are rejected. Imports above 2,000,000 characters are rejected.
- Rules cannot run custom code, fetch URLs or read external files.
- File manifest hashes are only checked against file contents when contents are supplied with the test.
- The JSON Schema engine compiles schemas with `new Function`, so a page served under a strict Content-Security-Policy without `unsafe-eval` will fail that rule type.

## App

- Data lives in your browser's localStorage. Clearing site data deletes it. There is no sync or backup other than export.
- Tested in headless Chromium only. Other browsers, real phones and assistive technology were not tested.
- No user accounts, no collaboration, no backend.
- The production bundle is large (about 1.7 MB before compression) because of the wallet libraries; there is no code splitting yet.

## Dependencies

- `bun audit` reports 39 advisories (18 high, 15 moderate, 6 low), all in transitive dependencies of the Circle and wallet packages that ship with the Arc Studio template. They are not part of ArcPilot's own code; only `elliptic` (low) appears in the production bundle.
- `scripts/compass-deploy*.ts` come from the Arc Studio template and need a package that exists only inside Arc Studio. They are excluded from lint and typecheck so a clean checkout passes `bun run check`; they will not run outside Arc Studio.
