# ArcPilot

> Built with Arc Studio - money-powered apps in minutes

This is the **project memory** - what Arc Studio remembers about building this app. It helps future agents (or humans) understand and extend the project.

---

## What This App Does

ArcPilot is an independent developer workbench for building, simulating, testing, inspecting and verifying ERC-8183 evaluators on Arc. Views: Dashboard, Evaluator Studio, Simulation Lab, Job Inspector, Conformance, Evidence, Reports, Docs. Chain access is read-only (getCode, eth_call, eth_getLogs). No contracts are deployed by this project.

## Tech Stack

- Frontend: React 18, Vite, TypeScript, Tailwind CSS
- Web3: wagmi v2, viem v2, ConnectKit
- Contracts: Solidity 0.8.28 + Foundry. Sources in `contracts/`, unit tests in `contracts/test/*.t.sol`. Build with `bun run contracts:build` (`forge build`), test with `bun run contracts:test` (`forge test`).
- Wallet: injected (MetaMask, etc.)
- Chain: Arc Testnet (Chain ID: 5042002, imported from `viem/chains`)
- Token: USDC (6 decimals) (Address: 0x3600000000000000000000000000000000000000, Chain: Arc Testnet)
- Toasts: Sonner

## Key Files

- `src/App.tsx` - App shell, sidebar navigation (`?v=` query routing)
- `src/engine/` - Pure TypeScript SDK: rules, evaluator, job state machine, scenarios, evidence, reports, conformance. No React or chain dependency.
- `src/chain/erc8183.ts` - Read-only viem adapter (getJob layouts, event scan, eth_call probes)
- `src/store/store.ts` - localStorage persistence (key `arcpilot:v1`)
- `src/views/` - One folder per module
- `cli/arcpilot.ts` - CLI (`bun run cli ...`)
- `docs/IMPLEMENTATION-NOTES.md` - Draft-vs-reference differences and open uncertainties
- Tests: `bun run test` (engine and view tests)
- `src/config.ts` - wagmi config (chains, connectors, transports)

## Share links

- Starter apps already ship `getShareBase`, `buildShareLink` and `installShareSync` in `src/lib/share.ts`; import them instead of rewriting them.
- Keep shareable state in the URL path or query, not in the `#fragment`.
- Never put a secret (private key, claim secret, seed phrase, session token, API key) in the URL path or query, encoded or not: every in-app path and query is mirrored to the visitor's studio.arc.io address bar and browser history and reaches servers. A bearer claim secret goes only in the `#fragment` appended to the share link (`` `${await buildShareLink('/claim')}#${secret}` ``) and is read from `location.hash` on load. A link to the app's own share URL shown inside the app must be copy-only or open in a new tab with `target="_blank" rel="noopener noreferrer"`.
- Build every link a user copies or sends with `buildShareLink()` from `src/lib/share.ts`.
- Keep the `installShareSync()` call in `src/main.tsx` when editing it; it keeps the Studio address bar in step with in-app navigation.
- Navigate inside the app with relative links.

## To Run

```bash
bun install
bun run dev
```
