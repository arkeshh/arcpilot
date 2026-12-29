# Security

ArcPilot is an independent developer test bench for a draft standard. It is **not** audited by an independent party and gives no security guarantee about any contract.

## What it can and cannot do

- It never signs or sends a transaction, never asks for a private key and never stores one. The optional evidence signature is made by your own wallet extension.
- Everything it saves stays in your browser. An RPC URL you add in Settings (which may contain a provider key) is saved unencrypted there.
- A custom RPC can return false chain data. Treat inspector and probe results as only as trustworthy as the RPC.

## Reporting a problem

Open a GitHub issue at https://github.com/arkeshh/arcpilot/issues. For something that should not be public yet (for example a way to make the evaluator accept a deliverable it should reject, or to freeze the page with a crafted schema or evidence file), describe it without exploit details in an issue and ask for a private channel.

Please include the version of ArcPilot (Settings, About), what you did, what you expected and what happened. Known limits are listed in `docs/KNOWN-LIMITATIONS.md` and the findings so far in `docs/qa/SECURITY-AUDIT.md`.

## Scope notes

- Rules, schemas and evidence files are treated as untrusted input: size-capped, parsed without executing anything, and rendered as text.
- Deterministic checks say the rules matched. They do not say a deliverable is true or good.
