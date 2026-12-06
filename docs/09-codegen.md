# 09 — Codegen

*Four generators. All plain Bun scripts under `scripts/`, all with a `--check` mode or
called by one that has.*

```bash
bun run gen:provider --stage <kind> --id <backend>/<model> [--backend b] [--heavy] [--ram n]
bun run gen:stage --kind <name> [--upstream a,b] [--pure]
bun run gen:registry [--check]
bun run gen:docs [--check]
```

`gen:registry --check` and `gen:docs --check` run inside `bun run check`, so a stale
barrel or a provider missing from the docs fails CI.

---

## Why generate at all

Each of these emits **several files that must agree**. Hand-writing emits most of them,
and the one you forget fails quietly:

| Forgotten | Symptom |
|---|---|
| registry entry | the provider is simply never reachable; nothing errors |
| module augmentation | `route("<kind>")` is not typed; something downstream is `never` |
| doc entry | the inventory says the provider does not exist |

ADR 0003 makes the argument for the registry specifically: a runtime glob cannot survive
`bun build --compile` and hides registration in behaviour rather than in a diff. A
generated barrel shows up in review, and `registry-sync.test.ts` turns "added a file,
forgot to register" into a CI failure.

---

## `gen:provider`

Emits the implementation, a test stub, and regenerates the barrel and the provider docs.
Validates the id against the same pattern `core/provider.ts` enforces, checks the stage
exists, and refuses to overwrite.

The template's `run()` yields a failing result per unit rather than throwing. That keeps
the scaffold type-clean and lint-clean so the **only** gate that stops it is the
documented one — the conventions grep reporting an unfinished scaffold. A scaffold that
trips three gates teaches nothing about which one matters.

## `gen:stage`

Emits `schema.ts` (IO plus the `declare module` augmentation), `stage.ts`, a test stub,
and regenerates the barrel and docs. `--pure` produces a provider-less stage with its own
`run()`, like `compose`.

It also edits `test/core/stage-kinds.test.ts`, which pins the exact set of kinds at
compile time. That assertion is what catches a missing augmentation, so a new stage has
to be added to it — and leaving that to the author means a bare `tsc` error with no hint
about the cause.

## `gen:registry`

Rewrites `src/generated/registry.ts`. Stages are emitted in **pipeline order**, derived
by topo-sorting their own `upstream` rather than from a maintained list, so the barrel
reads the way a run executes.

## `gen:docs`

Rewrites the provider inventory between markers in `docs/02-providers.md` from the
registry, so what is documented is what is registered.

---

## Reading a scaffold

Templates emit `"not implemented"`, and `scripts/conventions.ts` fails the check while
one survives. A scaffold cannot be merged unfinished.

Note the literal: AGENTS.md calls this the "`not implemented:` grep" with a colon the
templates do not emit. Matching the documented string would catch nothing, so the script
matches the one actually written.

---

## Not built

`gen:crud` (Phase 2) — the Hono API has no consumer until a UI exists (ADR 0009), and a
generator for resources nobody serves is ADR 0011's factory with one strategy.

## `gen:diagram`

Writes the pipeline diagram into `docs/01-architecture.md`, between BEGIN/END
markers, as Mermaid. Nodes are `allStages()`, edges are each stage's own `upstream`,
labels are `providersFor()` with heavy providers and their measured RAM called out.

It exists because three docs in this repo drifted from reality in a single evening,
and a picture rots faster than prose — nobody re-reads a diagram to check it. This
one cannot drift, because it *is* the registry.

`--check` is a gate. `gen:provider` and `gen:stage` both run it, so a new stage
cannot ship without appearing in the picture.
