# Live Arc Testnet run of the Deployment Lab (throwaway wallet)

**Status: deployed to Arc Testnet by a throwaway wallet, for testing. Not your deployment.** Testnet only; nothing here touches mainnet.

What this is: `bun run qa:deploy-live` drives the real app in a headless browser. The injected wallet is a **scripted stand-in** for wallet software; it signs transactions in Node with a freshly generated throwaway key (funded from the faucet, never stored in the repo, deleted after the run) and broadcasts them to the live Arc Testnet RPC. It is **not** MetaMask or any real wallet, and it does not test wallet-extension behaviour.

Result: **19 of 19 checks pass.** The app showed "Deployment confirmed onchain" only after a confirmed receipt, and it recorded the deployment only from that receipt.

## What was sent

| Action | Transaction | Time |
|---|---|---|
| Contract creation (deploy) | [`0x7823ae161db9e6613082019dc9d450a7ac2c655fc9a52d85541da42821860a96`](https://explorer.testnet.arc.io/tx/0x7823ae161db9e6613082019dc9d450a7ac2c655fc9a52d85541da42821860a96) | 2027-01-02T11:58:21.521Z |
| publishVersion (register the sample evaluator version) | [`0x92fd99852ecfb9ee05f3b357a7df1d01511208a00c938d8fa9e389f129c37581`](https://explorer.testnet.arc.io/tx/0x92fd99852ecfb9ee05f3b357a7df1d01511208a00c938d8fa9e389f129c37581) | 2027-01-02T11:58:40.999Z |
| deprecateVersion (mark it deprecated) | [`0x9e9bbf16b446bbb32fcbdfb717ad5827e238477edec673c7bbaa2a22bd4030e1`](https://explorer.testnet.arc.io/tx/0x9e9bbf16b446bbb32fcbdfb717ad5827e238477edec673c7bbaa2a22bd4030e1) | 2027-01-02T11:58:44.074Z |

- Registry contract: [`0x412b09179cadc78094e365596f365856d7e8b827`](https://explorer.testnet.arc.io/address/0x412b09179cadc78094e365596f365856d7e8b827)
- Throwaway wallet (deployer and owner of the one registered evaluator): `0x9c4E2759A17c713A0C0d9C2f0561454Eb890BB3d`

## Independently verified with `cast` (not through the app)

- The deployment receipt has status success, no `to`, and names the contract address above.
- The code at that address is **exactly** the runtime bytecode Foundry built (2,334 bytes, byte for byte).
- The publish transaction emitted `EvaluatorCreated` and `VersionPublished`; the deprecate transaction emitted `VersionDeprecated` (topic hashes checked against the event signatures).
- Gas used on the live chain: deployment 557,841; first publish 140,612; deprecate 32,028. These equal the Foundry figures (max publish 140,612, median deprecate 32,028).

## What this does and does not show

- It shows the app's deploy, record, verify, register and deprecate paths work end to end against the real Arc Testnet RPC, with real receipts and the real explorer link format.
- The registry has no owner, so the throwaway deployer has no special rights over this contract. Anyone can use it, including you: open **Deployment History**, choose **Track an existing registry**, and paste the address. The app will accept it only because the code matches the build. Or deploy your own copy from the Lab.
- The registration of the sample evaluator under the throwaway wallet is permanent (append-only by design). It is harmless test data.
- It does **not** show that a real wallet extension works.
- **Explorer source verification was not done.** I queried the explorer's API for this address after the run: it indexes the contract and its creation bytecode, but the contract's source is not verified there (the fields below were read directly, not through the app). The Lab's "explorer record" line reports exactly this. Source verification on the explorer is a separate manual step; the command for Arc's explorer has not been tested.
- The explorer address and transaction pages exist for the links in this report (both returned HTTP 200 when checked).
