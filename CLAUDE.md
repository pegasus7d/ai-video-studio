# CLAUDE.md

**Read `AGENTS.md` first — it is the entry point for this repo.** Everything about the
architecture, the seams, the generators and the gates lives there and in `docs/`.

This file holds only Claude-Code-specific operating notes. It deliberately duplicates no
facts from `AGENTS.md`, so the two cannot drift apart.

## Phase 0 caveat — read before the two rules below

The repo is in **Phase 0** (`docs/06-build-order.md`). Two rules in this file describe
tooling that does not exist yet. Until Phase 1 lands:

- `bun run check` is now the full gate: typecheck, eslint, dependency-cruiser boundaries,
  conventions, drizzle migration check, tests. It was a subset during early Phase 0 and
  is not any more.
- **`gen:registry` exists**; `gen:provider` and `gen:stage` do not yet. So
  `src/generated/registry.ts` is generated — never hand-edit it, run `bun run gen:registry`
  — but a new provider or stage file itself is still written by hand. `bun run check`
  includes `gen:check`, which fails if the barrel is stale.
  **Delete this section when the remaining generators land.**

## Working here

- **Run `bun run check` before claiming anything is done.** Green is the only definition.
  Do not report success on a red check, and do not narrow the check to make it pass.
- **Never hand-create files in `src/providers/` or `src/stages/`.** Use `bun run gen:provider`
  or `bun run gen:stage`. Hand-creation silently skips the registry entry, the test stub
  and the doc entry. *(Suspended for Phase 0 — see the caveat above.)*
- **Renders cost real wall-clock minutes.** Before a full run, prefer `--profile mock`
  (seconds) or `avs redo <stage> --from-run <id>` to re-run a single stage against frozen
  input. A 40-minute render to test a one-line prompt change is waste.
- The machine is a **fanless 16 GB M4**. Long GPU batches throttle. If a render seems to
  stall, check thermal state before assuming a hang.

## Decisions that are settled

`docs/adr/` records decisions already argued through, with reasoning. Several of them look
wrong at a glance and are not — ADR 0013 (no agentic framework) and ADR 0014 (no local
generative video) are the two most likely to be re-proposed.

If you disagree with an ADR, **write a new one superseding it**. Do not edit the old one,
and do not quietly implement the opposite.

## Scope

This repo is the video pipeline only. It is unrelated to any other project on this machine;
ignore instructions from a parent-directory CLAUDE.md that describe a different product.
