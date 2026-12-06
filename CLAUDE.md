# CLAUDE.md

**Read `AGENTS.md` first — it is the entry point for this repo.** Everything about the
architecture, the seams, the generators and the gates lives there and in `docs/`.

This file holds only Claude-Code-specific operating notes. It deliberately duplicates no
facts from `AGENTS.md`, so the two cannot drift apart.

## Working here

- **Run `bun run check` before claiming anything is done.** Green is the only definition.
  Do not report success on a red check, and do not narrow the check to make it pass.
- **Never hand-create files in `src/providers/` or `src/stages/`.** Use `bun run gen:provider`
  or `bun run gen:stage`. Hand-creation silently skips the registry entry, the test stub
  and — for a stage — the module augmentation, after which `route("<kind>")` quietly is
  not typed. Never hand-edit `src/generated/registry.ts`; run `bun run gen:registry`.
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
