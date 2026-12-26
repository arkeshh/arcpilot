# Team demo script (about 8 minutes)

Everything below runs in the app as it is. Nothing is mocked: the Lab and Conformance results are computed live, and the Inspector reads Arc Testnet. Sample data is labelled SAMPLE.

## Before you start (2 minutes)

- Open the app in a fresh browser window so it starts from the seeded sample state.
- Open the **Job Inspector** once and press **Use Arc Testnet reference contract**, enter job `196940` and press **Inspect job**. The first read can take several seconds because the public RPC rate-limits. Doing it before the meeting keeps the demo smooth.
- To show signing, connect a wallet extension in the header. Signing sends nothing onchain. Skip this if you do not have one.
- Know the two honest caveats (last section) before you are asked.

## Walkthrough

1. **Dashboard (30 s).** One sentence: ArcPilot is a workbench for testing ERC-8183 evaluators before they touch real jobs. Point at the SAMPLE and LIVE CHAIN DATA labels: demo data and chain data are never mixed.
2. **Evaluator Studio (90 s).** Open the sample evaluator. Show the seven rules, add an `expected_value` rule, press **Save**. Open the **Versions** tab and compare v1 with v2.
3. **Simulation Lab (2 min).** Press **Run all**: 12 scenarios pass. Click `05 Incorrect SHA-256 hash` and show the per-rule table (expected, actual, result, explanation). Then pick the modified copy of the evaluator, press **Run all** again, and show scenarios failing: the results are computed, not stored.
4. **Job Inspector (60 s).** Show job 196940: state, roles, deliverable commitment, events, lifecycle. If the events table is empty, the job is older than the lookback: press **Scan 10 times further back**.
5. **Conformance (2 min).** Local model tab: 200+ cases pass under the draft model. Switch **Model** to *Arc reference implementation*: the cases that differ from the draft (client `setBudget`, zero-budget `fund`, actions after expiry) now expect the reference behaviour. Then the on-chain tab: press **Probe every role and action**. Say plainly that job 196940 is finished, so agreement on it is weak evidence, and point to the notice. The stronger evidence is the fork run in `docs/qa/CONFORMANCE-REPORT.md`.
6. **Evidence (90 s).** In the Lab, run a test and press **Generate evidence bundle**. In Evidence: integrity verified, export JSON, change one character and import it to show the integrity check failing. Show the **Signature** panel (UNSIGNED, or sign with your wallet). Show **Compare with an onchain job**: a sample bundle against job 196940 reports MISMATCH, because it is not evidence for that job.
7. **Reports and CLI (30 s).** Reports: run history, baseline, regressions. In a terminal: `bun run cli run-suite --template api-research-report` and show the non-zero exit code on a regression.

## Say these before they are asked

- Deterministic checks do not judge whether a deliverable is accurate or good.
- A signature proves control of one key. It does not say who owns that key.
- No transactions were sent to Arc Testnet by this tool or by the review. The lifecycle tests ran on a local fork of the chain. Real token payouts, fees and hooks are not yet verified.
- The security review was done by the same side that built the tool. It is not a certification.
- ERC-8183 is a draft, and the Arc reference contract differs from it in the places listed in the Docs view (Known gaps).

## If something goes wrong in the demo

- Inspector shows an RPC error or "INCOMPLETE": the public RPC rate-limited. Wait a few seconds and press the button again.
- The Lab shows failures with the sample evaluator: you are on the modified copy. Choose the sample evaluator in the **Evaluator under test** list.
- Nothing loads at all: reload. State is stored in the browser, so your evaluators and runs are still there.
