# ai-video-studio

Turns a topic into a 10–25 minute narrated story video (history, mythology, true crime).
Fully local, zero API cost. Secondary output: 30–60s vertical shorts from the same pipeline.

> **Status: Phase 0, not yet implemented.** The commands below are the contract we are
> building toward, not working code. See `docs/06-build-order.md` for what exists.
> When Phase 0 lands, delete this block.

## Run it first

```bash
bun run demo         # ~20s video, real models, target under 2 minutes
bun run demo:mock    # ~10s, no models, what CI runs
bun run check        # typecheck + lint + boundaries + codegen + tests
```

**`bun run check` green is the only definition of done.** Not "it works on my machine",
not "the video looks fine". Green.

## Hardware you are running on

MacBook Air M4, **16 GB unified memory, fanless**. This is the binding constraint on
every decision in this repo. One heavy model is resident at a time; the Governor enforces
it. Do not propose anything that needs two models in memory at once.

## The three seams

1. **Model seam** — `Provider<K>`: batch in, async stream of per-unit results out.
   One file per model in `src/providers/<stage>/`.
2. **Step seam** — `Stage<K>`: `plan()` work units from upstream artifacts, `reduce()` after.
   One directory per step in `src/stages/<kind>/`.
3. **Renderer seam** — `Timeline` IR (JSON): a renderer-agnostic edit decision list.
   `compose` produces it; render providers consume it.

Plus two config seams that are **data, not code**: `profiles/*.yaml` (which model runs where)
and `formats/*.yaml` (output shape). Adding a provider, stage, format or renderer never
touches `src/core/` or `src/pipeline/`.

## Directory map

```
src/core/        contracts + kernel. Imports nothing outside core.
src/pipeline/    topo-sort, plan/lease/run/reduce loop, resume
src/stages/      one dir per stage; knows upstream artifacts, never providers
src/providers/   one file per model; knows its own stage only
src/shared/      helpers (ffmpeg, ass, kenburns, edit-parse); may import core only
src/api/         Hono server, SSE, run supervisor, the editor's routes
ui/              Vite + React + Tailwind + shadcn; its own package.json
agents/          one folder per agent: AGENT.md is its instruction, and its source code
profiles/        routing: stage -> ordered provider chain
characters/      narrators (rig.svg + rig.yaml, a Lottie, or a portrait sheet, ADR 0026); discovered, checked on load
formats/         output shape: canvas, structure, captions, container
compositions/    blocks/<id>/{block.yaml,block.html}: motion graphics a model fills, never writes (ADR 0022)
sidecars/        Python CLIs for MLX models. Batch JSONL in, JSONL out.
```

## Before defining a schema or entity

Check `docs/SCHEMAS.md` first and claim the name there — `bun run schemas:check`
fails the build on an exported shape that is not in it. It is an index of every table,
Zod schema, IR type and stage IO shape, with its owning file — so two agents cannot both
invent `Shot`. It records names and owners only, never fields: the owning file is the
truth, per ADR 0008.

## To add anything, run a generator

```bash
bun run gen:provider --stage <kind> --id <backend>/<model>   # new model
bun run gen:stage --kind <name> [--upstream a,b] [--pure]    # new pipeline step
bun run gen:registry   # rebuild the barrel (the others call it)
bun run gen:docs       # rebuild the provider inventory in docs/02-providers.md
bun run gen:diagram    # rebuild the pipeline diagram in docs/01-architecture.md
bun run gen:crud       # new API resource (Phase 2, not built)
```

**Never hand-create files in `src/providers/` or `src/stages/`.** The generators emit the
implementation, the registry entry, the test stub and the doc entry together. Hand-creating
means forgetting one of them. Templates emit `throw new Error("not implemented")`;
`gen:check` fails CI if one survives.

## Gates you will hit, and why

- **Boundaries** (`.dependency-cruiser.cjs`) — a provider cannot import another stage or
  another provider. Resolve siblings by id through `ctx.providersFor()`, never by import.
- **200-line file budget** — split per `docs/07-conventions.md`. Never into `utils.ts`.
- **No `any`** — the one sanctioned narrowing cast lives in `registry.providersFor()`.
- **`not implemented:` grep** — a scaffold cannot be merged unfinished.
- **A system instruction in `src/`** — instructions are data (`agents/`, ADR 0016). The
  same model on one corpus scored 30%, 15% and 85% across three wordings, so behaviour
  that swings that far belongs in a file a person reviews, diffs and hashes.
- **`agents:check`** — a pack must parse, declare every variable it uses, use every
  variable it declares, keep turn data out of its system instruction, and have the
  reference files it names.
- **`blocks:check`** — every block's manifest matches what its HTML reads, it loads no
  script and makes no timeline, and in Chrome it draws the same frames twice, draws
  something, and keeps its text out of the caption band. A new block is two files in
  `compositions/blocks/<id>/`; the gate is what makes discovery without a registry safe.
- **`schemas:check`** — every exported interface, type and Drizzle table is claimed in
  `docs/SCHEMAS.md`.
- **A pre-commit hook** runs the whole check. `bun run hooks:install` once per clone.

## The `avs` command

`avs` is this repo's CLI (`src/cli/index.ts`), exposed as a `bin` in `package.json`. Inside
the repo use `bun run src/cli/index.ts <cmd>`, or `bun link` once to get a global `avs`.
`bun run <script>` and `avs <cmd>` are not interchangeable: `bun run` invokes a package
script, `avs` invokes the CLI directly.

## Iterating

```bash
avs redo image --from-run run_017 --set providers.mlx/z-image-turbo.steps=9
avs compare run_017 run_018 --stage image
bun run eval edit --repeat 5     # an agent's score, with its spread (docs/08-running.md)
```

Re-run one stage against frozen input instead of paying a 40-minute full render.
Record what you tried in `docs/experiments.md` — including what failed.

## Before changing a decision

Read `docs/adr/`. If you disagree with one, **write a new ADR superseding it** — do not
edit the old one, and do not silently do the opposite. These record things already argued
through, including the ones most likely to look wrong at first glance (ADR 0013).

## Build two, then generalize

A seam exists where two real implementations exist today. One implementation gets a
function, not a factory. Full anti-pattern list in `docs/07-conventions.md`.

## Further reading

`ARCHITECTURE.md` (repo root) the end-to-end flow, prompt to video, with a diagram
that reads in a terminal · `00-overview` product · `01-architecture` seams · `02-providers` the model seam, with a
generated inventory · `03-pipeline` how a run executes · `04-config` profiles and formats
· `05-extending` what to run and where it goes · `06-build-order` what is next and what
is deliberately absent · `07-conventions` splitting, anti-patterns and the rules behind
them · `08-running` commands and what to reach for when something is wrong ·
`09-codegen` the generators · `10-editing` changing a video without
regenerating it · `11-chat` the surface it is all used through · `SCHEMAS.md` the name registry · `experiments.md`
what was tried, including what failed · `plans/01-agents` the agent seam and ADR 0016 · `plans/02-animation` the browser
renderer, IR v2 and ADRs 0017-0019 · `adr/` decisions already argued through

`ARCHITECTURE.md`, at the top level, is the end-to-end flow: a typed prompt to a rendered
video, across the server, the detached child and the sidecars.
