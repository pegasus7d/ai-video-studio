# CLAUDE.md

**Read `AGENTS.md` first — it is the entry point for this repo.** Everything about the
architecture, the seams, the generators and the gates lives there and in `docs/`.

This file holds only Claude-Code-specific operating notes. It deliberately duplicates no
facts from `AGENTS.md`, so the two cannot drift apart.

## Working here

- **Test-driven, and that means the test comes FIRST.** Write the failing test, watch it
  fail, then write the code. Not "tests afterwards", which is what gets written when the
  implementation already looks right — and it is how a status UI shipped with ten passing
  tests and two bugs that a single glance in a browser found. A test written after the
  code tends to assert what the code does; a test written before asserts what it should
  do. The difference is the whole point.
  - If you catch yourself writing the implementation first, stop and write the test.
  - Behaviour, not shape. `expect(screen.getByText("all 14 reused"))` is worth having;
    `expect(component).toBeDefined()` is not.
  - A bug found by hand is a missing test. Add it before the fix.
- **Run `bun run check` before claiming anything is done.** Green is the only definition.
  Do not report success on a red check, and do not narrow the check to make it pass.
  - A pre-commit hook runs it (`bun run hooks:install` once per clone, or any time
    `git config core.hooksPath` is unset). It exists because saying this was not
    enough: this repo has committed on red three times, twice because a one-line
    `bun run check | grep pass` reported the passing lines of a failing run.
  - When reading the check's output through a pipeline, grep for the FAILURE —
    `✖`, `error`, `fail` — not for the word "pass".
- **Never hand-create files in `src/providers/` or `src/stages/`.** Use `bun run gen:provider`
  or `bun run gen:stage`. Hand-creation silently skips the registry entry, the test stub
  and — for a stage — the module augmentation, after which `route("<kind>")` quietly is
  not typed. Never hand-edit `src/generated/registry.ts`; run `bun run gen:registry`.
- **Debugging a run starts with `avs timeline`** (`--failed`, `--json`). It is every
  stage, unit and model call of one run in order — plus the director turns and the
  parent run/edit that led to it — with the first failure and the
  slowest step on top and the exact `avs trace` command for each line's detail. Read it
  before reading code or re-running anything.
- **Renders cost real wall-clock minutes.** Before a full run, prefer `--profile mock`
  (seconds) or `avs redo <stage> --from-run <id>` to re-run a single stage against frozen
  input. A 40-minute render to test a one-line prompt change is waste.
- The machine is a **fanless 16 GB M4**. Long GPU batches throttle. If a render seems to
  stall, check thermal state before assuming a hang.
- **One render at a time, and check before starting one.** The Governor is per-process,
  so three `avs run` processes each believe they are alone; three FLUX sidecars on 16 GB
  is swap thrash and all three stall at 0% CPU producing nothing. `ps -eo pid,command |
  grep "[s]rc/cli/index.ts run"` before starting.
- **`ps` %CPU and RSS lie about MLX.** It allocates through Metal's unified memory, so a
  working FLUX shows ~0% CPU and ~100 MB RSS. Use `footprint -p <pid>`, which reports the
  real figure — 8-12 GB when it is working. A dead sidecar and a busy one look identical
  otherwise.
- **Changing a provider's behaviour means bumping `meta.version`.** `artifactId` hashes
  it, so without the bump a run after the fix happily reuses artifacts produced before
  it. Params cover params; only the version covers logic.
- **Do not restart the UI server while a render is going** if the run was started before
  the supervisor landed. Runs spawn detached now, but check `runs/<id>/run.log` is still
  growing before assuming a restart is free.

## Decisions that are settled

`docs/adr/` records decisions already argued through, with reasoning. Several of them look
wrong at a glance and are not — ADR 0013 (no agentic framework) and ADR 0014 (no local
generative video; 0026 and 0027 supersede it only for a talking head and for
image-to-video on a beat's still) are the two most likely to be re-proposed.

If you disagree with an ADR, **write a new one superseding it**. Do not edit the old one,
and do not quietly implement the opposite.

## Scope

This repo is the video pipeline only. It is unrelated to any other project on this machine;
ignore instructions from a parent-directory CLAUDE.md that describe a different product.
