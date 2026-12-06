# CLAUDE.md

**Read `AGENTS.md` first — it is the entry point for this repo.** Everything about the
architecture, the seams, the generators and the gates lives there and in `docs/`.

This file holds only Claude-Code-specific operating notes. It deliberately duplicates no
facts from `AGENTS.md`, so the two cannot drift apart.

## Phase 0 caveat — read before the two rules below

The repo is in **Phase 0** (`docs/06-build-order.md`). Two rules in this file describe
tooling that does not exist yet. Until Phase 1 lands:

- `bun run check` currently runs **typecheck + tests only**. Lint, boundaries and codegen
  are Phase 1 by design, so they can be tuned against working code. This is the honest
  Phase 0 subset, not a narrowed check — do not weaken it further to make something pass.
- **`gen:provider` and `gen:stage` do not exist yet.** Phase 0 files in `src/providers/`
  and `src/stages/` are hand-written against the build order, and `src/generated/registry.ts`
  is hand-written per ADR 0003. The generators arrive in Phase 1 and their first test is
  reproducing those files byte-for-byte. **Delete this section when Phase 1 lands.**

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
