# 06 — Build order

*Read this to know what to work on next, and what is deliberately not built yet.*

The ordering principle: **an ugly real video exists before anything is hardened.** There
are two failure modes, not one — a vibe-coded mess, and weeks of beautiful scaffolding that
never renders a frame. Phase 0 guards against the second; Phase 1 against the first.

Gates land in Phase 1 **on purpose**, so they are tuned against code that already works
rather than guessed at in advance.

> Day counts below are sequence, not schedule. They were written optimistically; the
> ordering is the useful part. Do not measure yourself against them.

---

## Phase 0 — an ugly real video

**Nothing else matters until `avs run fixtures/demo` produces a playable MP4.**

The directory layout is fixed on day 0 (it is free, and it is the cheapest gate there is),
but no enforcement tooling yet.

- Toolchain: `package.json`, `bun.lock`, **`tsconfig.json` with the strict set already on**,
  `profiles/{base,mock}.yaml`, and `sidecars/.venv` (uv, Python 3.12) with
  `sidecars/requirements.txt` frozen. ffmpeg is a system dependency, not a package.
  `bun run check` is **typecheck + tests** in Phase 0; the rest of it lands in Phase 1.
  Dependency majors are pinned as a set — see `adr/0015`.

- `core/`: `stage-kinds`, `provider`, `stage`, `hash`, `sidecar`, `db/schema` + `manifest`
  (put/find/isFresh only), `config/*.schema` (profile + format), `timeline`.
  Governor is a plain async mutex (`core/governor.ts`): heavy providers serialised,
  light ones concurrent, `load`/`unload` run around every lease and `unload` runs even
  when the body throws. No thermal, no eviction, no fallback chains — take the first entry.
- `registry.ts` reads a **hand-written** `src/generated/registry.ts`. The generator arrives
  in Phase 1 and its first test is reproducing this file byte-for-byte.
- Stages: `script` (fixture), `beats` (naive sentence split), `tts`, `stt`, `image`,
  `compose`, `render`. `video` and `upscale` exist routed to `none`.
- Providers: `fixture`, `mlx/kokoro`, `mlx/whisper-small`, `mlx/flux2-klein`,
  `ffmpeg/kenburns`, plus a `mock/*` for each (~20 lines each; Phase 1 needs them anyway).
- Sidecars: `_proto.py`, `mlx_tts.py`, `mlx_stt.py`, `mlx_image.py`.
- `shared/`: `ffmpeg.ts`, `ass.ts`, `kenburns.ts`.

**Done when:** the file plays, with burned captions, and the narration lines up.

---

## Phase 1 — harden what exists

- `bun run demo` + `demo:mock` + `test/e2e/demo.test.ts` + `fixtures/demo/expected.json`
- ~~eslint, `.dependency-cruiser.cjs`, widening `bun run check`~~ **done, early.** They
  were meant to be tuned against working code, and they were: the boundary rules were
  written after the seams existed and immediately caught a real conflict — ADR 0008 bans
  an `interface` in `stages/*/schema.ts`, but module augmentation *must* be an interface,
  so the rule exempts `declare module` blocks. Guessing that in advance was unlikely.
  `check` is now TWELVE gates: typecheck, lint, boundaries, conventions, `gen:check`,
  `gen:docs --check`, `gen:diagram --check`, `agents:check`, `schemas:check`, `db:check`,
  the test suite and the UI's own. A pre-commit hook runs the lot — added after three
  commits went in red, twice because `bun run check | grep pass` prints the passing
  lines of a failing run.
- ~~`gen:provider`, `gen:registry`, `gen:check`~~ **done**, as plain Bun scripts under
  `scripts/` rather than a `plopfile.ts`. Plop would have added a dependency and an
  interactive flow for what is two deterministic file writes; `gen-registry.ts` was
  already a plain script, so this follows it. All four generators exist: `gen:provider`, `gen:stage`, `gen:registry`, `gen:docs`.
- Contract tests + golden tests for the stages that now exist
- ~~`avs trace`, `run_artifacts`, `stage_runs`~~ **done.** The two tables exist because
  `artifacts.runId` records only which run first CREATED a row: filtering by it showed a
  resumed run as the handful of units it recomputed, and a fully-reused run as nothing
  at all. `run_artifacts` records what a run USED; `stage_runs` gives per-stage wall
  clock including lease waits, and makes a run that wrote nothing still findable.
- ~~`07-conventions`~~ **done** — written from what actually went wrong, so every rule
  names its scar. **all done** — 02 with a generated provider inventory, and every one written against code that runs.
- ~~Router fallback chains~~ **done** — unavailable providers are skipped with their
  reason, failed units retried by the next provider as a second pass, `none` terminates.
  Still owed on the Governor: budget accounting across concurrent light leases and
  eviction. Ollama `keep_alive: 0` is **done** — `ollama/qwen` and `ollama/qwen-beats`
  both implement `unload()`, which is what ADR 0006 asked for; the note that said no
  Ollama provider existed yet was stale for months.

---

## Phase 2 — features, each via a generator

**Done.** LLM `script`/`beats` providers, with grounding against source notes and a
deterministic check on what they write · `redo --from-run` · short-vertical format
(`formats/short.yaml`, plus `fit: blur` so a 2:3 portrait is not cropped to a chin) ·
image routing by embedding retrieval rather than agents (see `experiments.md`) ·
`hybrid/photo-or-generate`, which splits a batch between supplied photographs and
generated scenes.

**Done, and not in the original plan.** These came out of using the thing:

- `genScale` — generate below canvas size and let the renderer scale up. Cost is
  superlinear in pixels, so 0.67 is ~2x faster per frame (87 s against 180 s, measured
  over a full run).
- A **reuse penalty** in image selection. Scoring each beat alone put the same portrait
  in three of fourteen shots.
- **Face avoidance** in shot prompts. A diffusion model cannot be asked for a specific
  person, so every generated beat invented a different one. Framing away from faces is
  the mitigation; identity conditioning (FLUX Kontext) is the fix and is not built —
  the q4 weights are 9.62 GB and would not fit the Governor's budget.
- **Run-level `language`**, ISO 639-1, reaching script, TTS voice and Whisper together.
  Whisper detects per clip and put Chinese into a finished video's captions.
- The **Hono API and a UI** (Vite + React + Tailwind + shadcn). Deferred until a
  consumer existed; one does now.
- A **run supervisor**: renders spawn detached and are followed through their log, so
  restarting the server no longer kills them.
- **Editing** (`docs/10-editing.md`): a typed edit vocabulary, a deterministic parser
  that needs no model, edits applied inside the compose fold, and an append-only
  content-addressed history you can branch and come back through. An edit recomputes
  compose and render only; stepping back to a state already rendered is a cache hit.
  Not built: the model half (blocked on `JsonSchema` gaining `enum`/`anyOf`) and
  per-shot render units, which is what would make an edit cost seconds rather than one
  re-encode.

**`gen:crud` is dropped, not owed.** Every table here is append-only and
content-addressed. Generated write endpoints would let a manifest row drift from the
bytes it names, and that drift already cost a run — `isFresh` trusted a row whose files
were gone and reported "14 reused" while producing nothing. Reversing this needs an ADR,
not a ticket.

**`render/hyperframes` is done** — the browser renderer, and with it the first real
test of the renderer seam. It cost one provider, four files under `shared/`, two
profiles and nothing in `core/` or `pipeline/`. It brought blur-swap transitions,
caption lines with the spoken word lit, and a grain-and-vignette look layer, all of
which the ffmpeg path cannot do. A film's composition is still written per run into
`runs/<id>/composition-*/`, because it is generated from the Timeline rather than
authored; `compositions/blocks/` holds the one authored part, the motion-graphics blocks
a model fills by name (ADR 0022, plan 07 S5).

**Also done, out of order, because the chat needed them:** the brief is read from the
sentence (`animated`, how long, how many images) · uploads from the UI, with attached
images beating the profile's own directory · threads and messages as tables, with
rename and a soft delete · agent packs (`agents/*/AGENT.md`), a prompt manager, and
`Provider.identity()` so a changed instruction invalidates what it produced.

**Still owed:** `styles/` — now the most important item on this list, and renamed in
the planning to `Direction`: every adjective in our art direction turned into a number
(`docs/plans/03-direction.md`) · a **film check**, which does not exist in any form:
nothing in this project has ever measured its own output · thermal pacing (this machine
is a fanless M4 and nothing notices throttling) · `avs compare` · `bench` +
`benchmarks/` (recorded baselines; the absence of these is why a per-frame timing was
misreported twice) · `music` stage · `upscale` · `quality-paid.yaml` · Wan video — the
last two optional under ADR 0014.

---

## Deferred, and why

Every entry here was dropped on purpose. Do not add them back without an ADR.

| Deferred | Why |
|---|---|
| Hono API, `gen:crud` | No consumer until a UI exists |
| HyperFrames renderer | ffmpeg + ASS captions ship the long-form body; browser rendering only improves shorts and intros |
| Thermal monitor | Only matters once a 180-image batch is routine |
| Fallback chains, full governor | One model per stage, sequential, is already safe on 16 GB |
| `plugins/` directory, npm plugin loading | One consumer — violates build-two-then-generalize |
| `compose` `contribute()` hook | One stage needs it; generalize when a second does |
| `upscale`, `video` | `none` is a legal terminal and the video is watchable without them |
| Frontend test strategy | No frontend yet. Owed before the UI lands: component tests and visual regression on compositions |

---

## Status

**Phase 0 gate MET.** `avs run fixtures/demo --profile fast` produces a playable 960x540
h264+aac MP4 with burned captions, and `--profile voiced` adds real Kokoro narration with
Whisper word-level alignment. Resume is proven: deleting `runs/` entirely and re-running
reuses every artifact in 0.1s.

Built: core (hash, manifest, timeline, stage, provider, sidecar, db + drizzle migrations),
the pipeline loop, all seven stages, the hand-written registry barrel, the `avs` CLI, and
providers — `script/fixture`, `beats/naive`, `tts/{mock,mlx-kokoro}`,
`stt/{mock,mlx-whisper}`, `image/{mock,mlx-flux2-klein}`, `render/{mock,ffmpeg-kenburns}`.
Still mock: images, pending the FLUX weights.

Phase 0 core is being written **test-first** for the four pieces that are pure,
deterministic and already specified in `01-architecture.md` — `hash`, `manifest.isFresh()`
/`parents`, `timeline`/`compose`, and the naive `beats` split. A freshness bug in those
does not throw; it silently reuses a stale artifact and surfaces as a wrong video forty
minutes into a render. The rest of Phase 0 stays untested until Phase 1, as written above.

Docs `02`-`09` are now written, each against working code — which is what the ordering
above was protecting. Several would have been fiction if written first: `07` records the
ADR 0008 / module-augmentation conflict that only appeared when the lint rule was
applied, and `04` documents a profile schema that did not exist until a pipeline needed
one.
