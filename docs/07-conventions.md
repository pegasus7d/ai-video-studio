# 07 — Conventions

*Read this before splitting a file, naming one, or reaching for an abstraction.*

Every rule here is cited from somewhere else in the repo and earned by something that
actually went wrong. Where a rule has a scar, the scar is named — a convention you can
trace to a failure is one you can argue with.

---

## Splitting a file

The budget is **200 lines**, enforced by eslint `max-lines`, counting blanks and comments.

When it fires, **do not** create `utils.ts`. Find the seam. A file over budget almost
always does two jobs, and the split should name both.

Worked example, from this repo: `pipeline/run.ts` hit 235 lines when the Governor landed.
It split into

- `pipeline/run.ts` — run the DAG: plan, check freshness, lease, persist, reduce
- `pipeline/resolve.ts` — turn a stage plus a profile into something runnable

Two jobs, two names, neither of them "helpers". If you cannot name the second file after
what it *does*, you have not found the seam yet — keep the file long and think again.

### Banned filenames

`utils.ts` · `helpers.ts` · `types.ts` · `misc.ts` · `common.ts`

Enforced by `scripts/conventions.ts`. They are banned because they are not a seam, they
are a confession: nobody decided where the code belongs, so it went in the drawer. A file
named for its contents can be found; a drawer can only be searched.

Types live beside the thing they describe. A stage's IO is in `stages/<kind>/schema.ts`,
a provider's params are in the provider.

---

## Anti-patterns

The full list AGENTS.md and ADR 0011 point at.

| Anti-pattern | Instead |
|---|---|
| `BaseProvider`, `AbstractStage` | Object literals via `defineProvider` / `defineStage` |
| DI container | Constructors take a `deps` object; the CLI wires it in one file |
| Repository layer over Drizzle | `manifest.ts` is the one query module |
| `utils.ts` and friends | Name the file after what it does |
| A factory with one strategy | A function |
| A plugin system with one plugin | An import |
| An interface with one implementation | The implementation |
| A config flag nothing sets | Delete it; add it when a caller exists |
| Re-exporting a module to "keep imports tidy" | Import from where it is defined |

**Build two, then generalize** (ADR 0011). A seam — interface plus registry plus config
routing — exists where two real implementations exist *today*. `plugins/`, npm plugin
loading and the `compose` `contribute()` hook were all dropped for having exactly one
consumer.

The counter-example, so the rule is not read as "never abstract": `Provider.weights()`
was added to the contract because kokoro, whisper and flux all needed it. Three callers,
not a guess about a fourth.

### The one sanctioned cast

`registry.providersFor()` — the registry is heterogeneous by construction, so the
alternative is a cast at every call site instead of exactly one. Everywhere else, make the
types work. When the pipeline needed to move units through a common loop, three
`as unknown as` casts looked necessary; binding the provider's params inside a function
generic in `P` removed all three.

---

## Shapes are defined once

ADR 0008: Drizzle tables are the source of truth for persisted shapes, `drizzle-zod`
derives validators, types are `z.infer` or `typeof table.$inferSelect`. Writing an
`interface` describing data in `core/db/**`, `core/config/**` or `stages/*/schema.ts` is a
lint error.

**Exception, and it is load-bearing:** module augmentation must be an `interface` —
a type alias cannot augment — so `declare module { interface StageKinds }` is exempt.
Written literally, ADR 0008's rule forbids the mechanism the open stage set is built on.
The eslint selector is `:not(TSModuleBlock) > TSInterfaceDeclaration` for that reason.

Check `docs/SCHEMAS.md` before defining any schema, table or IR type, and claim the name
there. It is an index of owners, never a copy of fields — a second copy of a shape is the
drift ADR 0008 exists to prevent.

---

## Errors say what to do

An error message is read by someone who does not know what you knew. Name the fix.

```
`${bin.path} has no libass; burned captions need \`brew install ffmpeg-full\``
`${meta.id} needs ${meta.ramGB} GB and does not fit the budget of ${budget} GB`
`profile routes ${stage} to ${id}, which is not a registered ${stage} provider`
```

`isAvailable()` exists so a missing dependency fails at the start of a run rather than
forty minutes in. It was written before anything called it, and a missing libass surfaced
as a cryptic ffmpeg error for weeks of commits. A contract method nobody calls is
decoration.

---

## Record what happened, not what you asked for

ADR 0010: if it is not a column, it is not recorded — and what *is* recorded must be true.

The image sidecar reported the size it was asked for. FLUX rounds both dimensions down to
a multiple of 16, so a 960x540 request wrote 960x528 and the manifest claimed 960x540.
Read the artifact back and report that.

The same rule applies to measurements. `ramGB` is the Governor's only input and was 6
because someone picked 6. It is now `mlx.get_peak_memory()`, reported per unit, so it can
be checked. RSS is not a substitute: MLX allocates through unified memory and `ps` gave a
50x spread across a single generation.

---

## Log before the slow thing

A log line after an expensive step tells you nothing while the step is running, and a
stuck step is indistinguishable from a hung process.

`mlx_image.py` logged after importing mflux. A twenty-minute hang produced no output at
all; the cause was a second model download nobody had asked for. Log *before* the import,
time it, and log the values that change behaviour.

Sidecar stdout carries ONLY protocol lines. Library code cannot be trusted with that —
mlx_audio prints to stdout — so `_proto.py` captures the real stdout at import and rebinds
`sys.stdout` to stderr. Diagnostics by construction, not by good manners.

---

## Two components can each be right and still not meet

`hybrid` built absolute paths; `local/folder` matched bare filenames. Each was correct
in isolation and both had passing tests. Joined, they produced
`.../images/Users/.../images/punisher.jpg` and every photo beat failed.

A seam needs its convention stated and tested at the seam, not twice at the ends.

## A pass that improves wording must not touch facts

`critiqueAndRevise` rewrote "Four years" as "Three years" while the critique had only
called the phrasing wordy. The grounding check missed it because it looked for numerals
of three digits or more, and the quantity was a word.

Any pass that rewrites text needs to be told, explicitly, that names, numbers, dates and
places survive unchanged — and whatever checks it has to be able to see the thing it
would most plausibly break.

## Mocks prove the plumbing, not the design

Mock providers exist so CI runs without weights. They do not validate the design, and
three times a real model falsified something a mock had encoded:

- Whisper emits words that overlap their neighbour; the mock's tidy spacing hid that the
  Timeline schema would reject real output.
- mlx_audio prints to stdout and corrupted the JSONL stream.
- `mock/image` and `mlx/flux2-klein` wrote to the same path, because the artifact path
  keyed on input but not provider — invisible until two real providers planned the same
  unit from identical input.

A green mock suite means the wiring holds. Run the real thing before believing the design.

---

## What gets a test first

Pure, deterministic, and already specified: write the test first. `hash`,
`manifest.isFresh()`, `timeline`, the `beats` split, `kenburns`, `ass`.

Everything touching a model or ffmpeg: write it, run it, then pin what it actually does.
Validate with an external tool where one exists — `ffprobe` reads the output rather than
trusting the code's own header arithmetic back.

A test that cannot fail is decoration. The compile-time stage-kinds assertion was checked
by adding a phantom kind and confirming two `tsc` errors; the boundary rules by committing
a forbidden import and confirming they named it.
