# Interface notes

Date: 2026-12-27. The interface was redesigned as a dark-first developer command center. The engine, the stored data, the CLI and the chain code were not changed in behaviour. This file lists what changed and what is deliberately modest.

## Pages

| Before | Now | Notes |
| --- | --- | --- |
| Dashboard | Overview | Summary cards, recent test activity, workspace health, recent changes, quick actions |
| Evaluator Studio | Evaluator Studio | Visual builder with grouped rules, JSON editor, summary and JSON preview, test, versions |
| Simulation Lab | Scenario Lab | Library with search and filters, results, execution log, progress while a suite runs |
| Job Inspector | Contract Inspector | Job header, then Overview, Roles, Budget, Events and Raw data tabs |
| Conformance | Conformance Center | Conformance matrix (new), model cases, on-chain probes |
| Evidence | Evidence Vault | Search and filters, verification of every bundle, signature and chain comparison |
| Reports | Regression History | Timeline of runs, baselines, comparison of any two runs, rule-level changes |
| Docs | Documentation | Topic navigation and full-text search |
| (none) | Settings | Workspace name, theme, network, local data (backup, restore, delete), about |

URLs keep the same `?v=` names, so old links still open the right page. Saved data is untouched: run suites keep their original internal names, so existing baselines still match.

## Things that are real, and things that are modest on purpose

- **Workspace.** A workspace is the data saved in this browser. The selector shows its name (renamable in Settings) and offers a backup and a link to its settings. There is only one workspace; ArcPilot has no accounts or server, so it does not pretend to list others.
- **Profile menu.** Local profile with no account. It shows the connected wallet if there is one, and has the theme, Settings and Documentation. The wallet is used only if you choose to sign an evidence bundle.
- **Overview health.** The four checks (evaluator valid, scenarios passing, evidence verified, regression stable) are computed from your saved data when the page opens. A check with nothing to examine counts as not green.
- **Conformance matrix.** Rows are written from `docs/qa/CONFORMANCE-REPORT.md` and `docs/qa/TESTNET-LIVE-REPORT.md`, each labelled with how it was observed (live testnet, local fork, source reading). One row, the count of ArcPilot's own model cases, is computed in your browser. Source reading is never counted as a pass.
- **Rule groups.** Structure, Integrity, Business logic, Timing and Submission metadata only organise the Visual builder. They are not saved in a configuration and do not change its hash.
- **Not included.** There is no notification bell, because nothing produces notifications.

## Keyboard and accessibility

Ctrl/Cmd + K opens the command palette (arrow keys, Enter, Escape). Menus and dialogs close with Escape and return focus; confirmation dialogs focus the safe choice for destructive actions. The sidebar is a landmark with `aria-current` on the open page, icon-only buttons have labels, and status is never shown by colour alone. This has not been checked with a screen reader.

## 2026-01-02 additions

New pages: **Contract Deployment Lab** and **Deployment History** (sidebar section "Deployment"). New Evaluator Studio tabs: **Coverage**, **Compare**, **Registry**. New in the Scenario Lab: **Failure debugger** under a failing scenario. New on the Overview: **Load demo workspace**. The deployment records are stored in the browser like everything else and are included in the backup and the "Local data" counts in Settings.
