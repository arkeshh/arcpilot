# Contract Deployment Lab

The Lab deploys `ArcPilotEvaluatorRegistry` to **Arc Testnet** from **your own wallet**. ArcPilot never holds a key, never deploys on its own, and has no mainnet path.

## What it guarantees (and where that is enforced)

| Rule | Enforced by |
| --- | --- |
| Testnet only | The target chain is fixed at 5042002. The Lab sends only if the RPC's `eth_chainId` **and** the wallet's chain ID are both 5042002, checked again immediately before sending. |
| Never silent | A confirmation dialog lists the network, your address, the creation-code keccak256 and the estimated fee. Your wallet then shows its own approval. Cancelling either sends nothing. |
| Success only from the chain | A deployment is recorded as confirmed only when a receipt with status success **and** a contract address comes back. A reverted transaction is recorded as failed with no address. A transaction that is not confirmed after 5 minutes is shown as "unconfirmed" and is **not** recorded. |
| Honest errors | A declined wallet request, missing funds, a wrong network and an unreachable RPC are reported differently. For an RPC error the Lab says the transaction may or may not have been sent. |
| No invented data | Addresses, hashes, blocks and explorer links come from the receipt and the chain registry. The history refuses to store a confirmed deployment without a valid address. |
| No secrets | There is no private-key or seed-phrase input anywhere. Only your wallet signs. |

## Steps

1. Open **Contract Deployment Lab**. The artifact validation must show **Valid** (exactly the designed functions, events and errors; no constructor, payable, admin, pause or upgrade function; the compiler metadata decodes).
2. Connect your wallet. If it is on another network, use **Switch wallet to Arc Testnet**.
3. Press **Check gas and balance**. It reads the chain ID from the RPC, estimates gas for this exact bytecode and checks your balance. It sends nothing. Arc's gas token is USDC, so the balance is one number.
4. Press **Review and deploy**, read the dialog, choose **Continue to my wallet**, and approve in the wallet.
5. Wait for "Deployment confirmed onchain". The Lab then verifies the deployed code: the executable code, the compiler metadata, and the creation transaction (its input must equal the build's creation code). **Deployment History** keeps the record; you can export the ABI and a metadata file.

## Verification status, stated plainly

- **Code match** is what ArcPilot checks itself. *Exact match* means the runtime code and the metadata equal this app's build. *Same code, other metadata* means identical executable code from a different compile input.
- **Source verification on the explorer** is a separate step that ArcPilot does not perform. The Lab reads the explorer's record and reports it, and "unavailable" means the explorer could not be read, not that the source is unverified. To verify the source, use the explorer's "verify contract" page (standard JSON input from `forge`) or `forge verify-contract`; the exact flags for Arc's explorer were not tested for this project.
- A confirmed record means the chain returned a successful receipt with that address. It does not say who wrote the source.

## After deploying

- **Evaluator Studio, Registry tab:** choose the registry, *Check registration* (read-only), *Register this version* or *Deprecate* (each asks for confirmation and a wallet approval, and is recorded only after a confirmed receipt).
- **Deployment History:** re-verify an entry at any time, or track a registry address you deployed elsewhere. An address is added only if its code passes the check.

## What has and has not been tested

- The contract, the verification code and the canonicalization are covered by Foundry tests (61), a local Arc Testnet fork run (30 checks) and unit tests.
- The Lab and the Registry tab are covered by a browser test (`bun run qa:deploy`, 20 checks) that uses a **scripted stand-in wallet** connected to a **local fork**. It exercises the confirmation, the wallet refusing, one transaction per approval, receipt handling and the history. It proves the app's behaviour, **not** the behaviour of any real wallet extension, and it never touched the live Arc Testnet.
- **Not tested:** a real wallet extension (for example MetaMask), a live Arc Testnet deployment, and the explorer verification lookup against the live explorer. The first live deployment is yours to make and to check.

## Manual steps that remain

1. Fund the wallet you will deploy from with testnet USDC (Arc Studio's **Get test USDC** in the sidebar, or the Circle faucet).
2. Do the five steps above in a browser with your wallet extension.
3. Optionally verify the source on the explorer.
4. Tell ArcPilot the result: the history already has it. If anything looks different from what this document says, treat the chain as the truth and report it.
