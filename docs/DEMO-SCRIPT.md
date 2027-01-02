# Team demo script (about 8 minutes)

Everything below runs in the app as it is. Nothing is mocked: the Lab and Conformance results are computed live, and the Inspector reads Arc Testnet. Sample data is labelled SAMPLE.

## Before you start (2 minutes)

- Open the app in a fresh browser window so it starts from the seeded sample state.
- Open the **Contract Inspector** once and press **Use Arc Testnet reference contract**, enter job `196940` and press **Inspect job**. The first read can take several seconds because the public RPC rate-limits. Doing it before the meeting keeps the demo smooth.
- To show signing, connect a wallet extension in the header. Signing sends nothing onchain. Skip this if you do not have one.
- Know the two honest caveats (last section) before you are asked.

## Walkthrough

1. **Overview (30 s).** One sentence: ArcPilot is a workbench for testing ERC-8183 evaluators before they touch real jobs. Point at the SAMPLE and LIVE CHAIN DATA labels: demo data and chain data are never mixed.
2. **Evaluator Studio (90 s).** Open the sample evaluator. Show the seven rules, add an `expected_value` rule, press **Save changes**. Show the **In plain English** panel (each rule as one sentence a non-developer can check), the **JSON editor** tab and the summary panel, then open the **Versions** tab and compare v1 with v2.
3. **Scenario Lab (2 min).** Press **Run suite**: 12 scenarios pass and the execution log fills in. Click `05 Incorrect SHA-256 hash` and show the per-rule table (expected, actual, result, explanation). Then open the **Adversarial** filter and press **Run adversarial**: 33 hostile cases (boundaries, hash formats, parser quirks, wrong callers). Open a *Blind spot* case such as `X43` and say what it means: some things no deterministic rule can catch, so a PASS is never a quality judgement. Then pick the modified copy of the evaluator, press **Run suite** again, and show scenarios failing: the results are computed, not stored.
4. **Contract Inspector (60 s).** Show job 196940: state, roles, deliverable commitment, events, lifecycle. If the events table is empty, the job is older than the lookback: press **Scan 10 times further back**.
5. **Conformance Center (2 min).** Start on the conformance matrix: draft versus Arc reference, with Pass, Different, Unsupported and Not tested rows. Then the model cases tab: 200+ cases pass under the draft model. Switch **Model** to *Arc reference implementation*: the cases that differ from the draft (client `setBudget`, zero-budget `fund`, actions after expiry) now expect the reference behaviour. Then the on-chain tab: press **Probe every role and action**. Say plainly that job 196940 is finished, so agreement on it is weak evidence, and point to the notice. The stronger evidence is the fork run in `docs/qa/CONFORMANCE-REPORT.md`.
6. **Evidence Vault (90 s).** In the Scenario Lab, run a test and press **Generate evidence bundle**. In Evidence: integrity verified, export JSON, change one character and import it to show the integrity check failing. Show the **Signature** panel (UNSIGNED, or sign with your wallet). Show **Compare with an onchain job**: a sample bundle against job 196940 reports MISMATCH, because it is not evidence for that job.
7. **Regression History and CLI (30 s).** Regression History: run history, baseline, regressions. In a terminal: `bun run cli run-suite --template api-research-report` and show the non-zero exit code on a regression. Optional: `printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | bun mcp/arcpilot-mcp.ts` lists the four read-only tools an AI agent can call. The MCP server has only been tested at the protocol level, not with a real MCP client, so skip it unless you have tried it.

## Say these before they are asked

- Deterministic checks do not judge whether a deliverable is accurate or good.
- A signature proves control of one key. It does not say who owns that key.
- ArcPilot itself never sends transactions. The review sent 11 real Arc Testnet transactions from throwaway wallets (one completion and one refund, 0.01 USDC each): `docs/qa/TESTNET-LIVE-REPORT.md`. The fee arithmetic was checked on a local fork with a stand-in token, not live and not with Arc's USDC token (both fees are 0 on the deployment); hooks were never exercised.
- The security review was done by the same side that built the tool. It is not a certification.
- ERC-8183 is a draft, and the Arc reference contract differs from it in the places listed in the Docs view (Known gaps).

## If something goes wrong in the demo

- Inspector shows an RPC error or "INCOMPLETE": the public RPC rate-limited. Wait a few seconds and press the button again.
- The Lab shows failures with the sample evaluator: you are on the modified copy. Choose the sample evaluator in the **Evaluator under test** list.
- Nothing loads at all: reload. State is stored in the browser, so your evaluators and runs are still there.

## Optional: the registry and Deployment Lab (2 minutes, only if you have tried it yourself)

The registry contract is built and tested but **not deployed**, and the wallet flows were tested only with a scripted wallet on a local fork. If you show it, open **Contract Deployment Lab**, point at the artifact validation and the note "Testnet only, never automatic", and say plainly that nothing has been deployed yet. Do not claim a deployment that has not happened. If you have deployed it from your own wallet beforehand, show **Deployment History** (confirmed, exact code match) and the **Registry** tab (register, then "Registered and current").

New quick things to show: **Load demo workspace** on the Overview (labelled sample data), the **Failure debugger** under a failing scenario in the Scenario Lab, and the **Coverage** and **Compare** tabs in Evaluator Studio.
