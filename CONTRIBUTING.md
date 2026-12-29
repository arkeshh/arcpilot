# Contributing

Thanks for looking. ArcPilot is a small project; clear bug reports and small, tested changes help most.

## Set up

```
bun install
bun run dev        # the app
bun run check      # lint and typecheck
bun run test       # unit and view tests
```

## Before you open a pull request

- `bun run check` and `bun run test` pass.
- A change to evaluator or state-machine behaviour comes with a test. If it changes what the Arc reference contract is said to do, it needs evidence: a fork run (`bun run qa:fork`, `bun run qa:fees`) or a live read (`bun run qa:testnet`). Do not edit `docs/qa` results by hand.
- Do not state a number you have not measured (rate limits, block ranges, costs).
- Keep the wording honest: a deterministic PASS is not a quality judgement, a hash is not authenticity.

## Where things are

- `src/engine`: evaluator, state machine, evidence, scenarios. No UI or network. Also used by `cli/` and `mcp/`.
- `src/chain`: read-only Arc access.
- `src/views`: one folder per page.
- `docs`: reports, limits and the research notes.
