# 01 — Architecture

*Read this before changing anything in `src/core/` or `src/pipeline/`, or when you need to
know where a new piece of code belongs.*

## The one idea

Three seams, each a plain data contract. `src/core/` owns all three and imports nothing
from the rest of the tree. Everything else plugs in.

| Seam | Contract | Who plugs in |
|---|---|---|
| Model | `Provider<K>` — batch in, async stream of per-unit results out | one file per model in `src/providers/<stage>/` |
| Step | `Stage<K>` — `plan()` units, `reduce()` after | one dir per step in `src/stages/<kind>/` |
| Renderer | `Timeline` IR (JSON) — renderer-agnostic edit decision list | render providers consume it |

Plus two **data** seams: `profiles/*.yaml` (routing) and `formats/*.yaml` (output shape). A profile is also a **recipe**
(ADR 0045): the graph the Workflow panel shows and the chat changes. A saved one lives in `recipes/` and may add `wires`.

## Where work runs

| | |
|---|---|
| Server (`src/api/`) | reads the chat, keeps threads and edits, starts runs, serves the page on 127.0.0.1:4321 |
| Run (`avs run`, a detached child) | the pipeline: the Governor, the manifest, the models. It outlives a server restart |
| Sidecars | one Python process a batch: Kokoro, Maya 2, Whisper, FLUX, ACE-Step |
| Ollama | the brain (Qwen3.5 35B), embeddings, and the vision model that looks at pictures |
| Colab | MiniMax H3, through `scripts/h3.sh`; and the brain, while `scripts/colab/brain.sh` has it up |

## The open stage set

Stages are not an enum — an enum would make "add a stage" a core edit. Instead
`src/core/stage-kinds.ts` holds an intentionally empty interface that each stage augments
from its own file:

```ts
export interface StageKinds {}                      // never edit this file
export type StageKind = keyof StageKinds & string;
```

```ts
// src/stages/tts/schema.ts
declare module "@core/stage-kinds" {
  interface StageKinds { tts: { in: z.infer<typeof TtsIn>; out: z.infer<typeof TtsOut> } }
}
```

Core stays closed; the set of stages stays open; `route("tts")` is still fully typed.

## Provider contract

```ts
export interface Provider<K extends StageKind, P> {
  meta: ProviderMeta<K>;        // id, stage, backend, ramGB, heavy, costPerUnit, quality, version
  params: ZodType<P>;           // validates this provider's block in the profile
  isAvailable(): Promise<Availability>;
  load?(ctx: RunContext): Promise<void>;
  unload?(): Promise<void>;
  run(units: ReadonlyArray<WorkUnit<StageIn<K>>>, params: P, ctx: RunContext)
    : AsyncIterable<UnitResult<StageOut<K>>>;
}
```

**`run()` takes the whole batch and yields per unit.** This is deliberate and load-bearing:
it makes batch-by-model a property of the kernel rather than each provider's problem, and
it gives crash-safe incremental persistence for free. A `kill -9` at image 117 of 180 loses
image 117 and nothing else.

## Governor — the 16 GB constraint, encoded

One heavy model resident at a time. A provider whose `ramGB` is more than `totalGB - reserveGB` is refused
(5 GB is kept for macOS, Bun, ffmpeg and Chromium, so the budget is 11 GB on a 16 GB machine).

Consequences that are easy to get wrong:

- **The pipeline batches by model, not by scene.** Transcribe everything → unload →
  generate all images → unload. Per-scene iteration would swap models 180 times.
- **Ollama is a daemon we do not own.** Its providers' `unload()` sends `keep_alive: 0`,
  put off while the next lease holds the same model, so the brain loads once a run (ADR 0045).
- **There is no thermal pacing.** The machine is fanless, and a long GPU batch throttles.

## Manifest — cache, trace and resume are one thing

There is no separate trace file. The `artifacts` table *is* the trace.

```
id  projectId  runId  stage  formatId  unitId  inputHash  providerId  providerVersion
paramsHash  seed  status  paths  out  parents  durationMs  costUsd  error  createdAt
```

Freshness is Merkle-style: a unit's `parents` are upstream artifact ids, which are content
hashes. Regenerate an image → its id changes → `compose`'s `inputHash` changes → `compose`
and `render` go stale automatically. **No cascade bookkeeping exists, by design.**

The rule that keeps this honest: *if it is not a column, it is not recorded.* Anything an
agent needs to debug a unit must be in the table, because the resume logic reads the same
rows — so the two cannot drift apart.

## The pipeline, generated

Drawn from the registry, not by hand: nodes are `allStages()`, edges are each
stage's own `upstream`, labels are `providersFor()`. It cannot drift from the code
because it is the code. `bun run gen:diagram --check` is a gate.

<!-- BEGIN GENERATED: bun run gen:diagram -->

```mermaid
flowchart LR
  script["<b>script</b><br/>fixture<br/>ollama/qwen (heavy 11GB)"]
  beats["<b>beats</b><br/>episode/scene<br/>naive<br/>ollama/h3-dialogue (heavy 11GB)<br/>ollama/h3-shots (heavy 11GB)<br/>ollama/qwen-beats (heavy 11GB)"]
  ingest["<b>ingest</b><br/>ffmpeg/probe"]
  camera["<b>camera</b><br/>mock/camera<br/>opencv/planar"]
  tts["<b>tts</b><br/>mlx/kokoro<br/>mlx/libra (heavy 3.5GB)<br/>mlx/maya2 (heavy 7.5GB)<br/>mlx/voxcpm2 (heavy 8GB)<br/>mlx/zonos3 (heavy 6.5GB)<br/>mock/tts<br/>takes/best (heavy 11GB)"]
  stt["<b>stt</b><br/>mlx/whisper-small<br/>mock/stt"]
  image["<b>image</b><br/>hybrid/photo-or-generate<br/>local/folder<br/>mlx/flux2-klein (heavy 6.5GB)<br/>mock/image<br/>series/place<br/>series/speaker"]
  music["<b>music</b><br/>ffmpeg/bed<br/>mlx/ace-step-1.5 (heavy 13GB)"]
  sfx["<b>sfx</b><br/>library/cc0<br/>mlx/stable-audio-3 (heavy 5GB)"]
  transcribe["<b>transcribe</b><br/>mlx/whisper-asr<br/>mock/transcribe"]
  lipsync["<b>lipsync</b><br/>envelope/rms"]
  landmarks["<b>landmarks</b><br/>mock/landmarks"]
  matte["<b>matte</b><br/>mock/matte"]
  motion["<b>motion</b><br/>ollama/qwen-ambient (heavy 11GB)"]
  video["<b>video</b><br/>comfy/workflow (heavy 20GB)<br/>mock/video<br/>sdcpp/minimax-h3 (heavy 11GB)"]
  finish["<b>finish</b><br/>comfy/finish (heavy 6GB)<br/>mock/finish"]
  compose["<b>compose</b><br/>pure stage"]
  render["<b>render</b><br/>browser/hyperframes<br/>ffmpeg/kenburns<br/>mock/render"]
  check["<b>check</b><br/>ffmpeg/scene-check<br/>mock/check"]
  judge["<b>judge</b><br/>ollama/qwen3-vl (heavy 7.5GB)"]
  shots["<b>shots</b><br/>ffmpeg/scene<br/>pyscenedetect/content"]
  workflow["<b>workflow</b><br/>comfy/pass (heavy 20GB)<br/>mock/pass"]
  script --> beats
  ingest --> camera
  beats --> tts
  beats --> stt
  tts --> stt
  beats --> image
  tts --> music
  ingest --> music
  beats --> music
  beats --> sfx
  ingest --> transcribe
  tts --> lipsync
  stt --> lipsync
  ingest --> landmarks
  ingest --> matte
  beats --> motion
  image --> motion
  beats --> video
  image --> video
  tts --> video
  motion --> video
  beats --> finish
  image --> finish
  video --> finish
  beats --> compose
  tts --> compose
  stt --> compose
  image --> compose
  music --> compose
  sfx --> compose
  ingest --> compose
  transcribe --> compose
  lipsync --> compose
  landmarks --> compose
  matte --> compose
  camera --> compose
  video --> compose
  finish --> compose
  compose --> render
  beats --> check
  compose --> check
  video --> check
  render --> check
  beats --> judge
  image --> judge
  video --> judge
  ingest --> shots
```

<!-- END GENERATED -->

## Timeline IR — the renderer seam

`compose` is a pure stage (no provider) that emits `Timeline`: canvas, segments, shots with
Ken Burns rects, word-level caption cues, audio tracks, and an asset map. Render providers
consume it and know nothing about each other.

`Timeline` is a union on `version` ([ADR 0017](adr/0017-timeline-ir-v2.md)). v1
(`core/timeline-v1.ts`) is the above, and is what compose emits for a film of stills. v2
(`core/timeline-elements.ts`) keeps the base track of abutting shots and gives each an
ordered list of elements (image, text, solid, video, block), adds `overlays` that may span
shots, transitions on the boundary, a caption track with a style, and audio with
in/out-points, fades and `linkId` for a video's own sound. `core/timeline-upgrade.ts`
holds `requirements()` (what a film needs a renderer to draw), `upgrade()` (v1 → v2,
needing nothing) and `downgrade()` (back, for a film that needs nothing). Each renderer
refuses, naming the requirement, what it cannot draw. Readers of a recorded film — the
check, the editor, the tools — read v1 through `timelineFromArtifact`.

This is what makes the renderer swappable by config. `browser/hyperframes` is the second renderer: Chrome driven by
`playwright-core`, seeking a paused timeline (anime.js under our own wrapper, ADR 0028) frame by frame and piping JPEGs to
ffmpeg. Nothing in `core/` or `pipeline/` knows which of the two draws a film.

What the two renderers are for:

| | `ffmpeg/kenburns` | `browser/hyperframes` |
|---|---|---|
| Speed | near real time | ~0.4 s per second of video at 540p, ~1 s at 1080p |
| Motion | one Ken Burns push per shot (over 4 s: push, pan, pull, `sub-shots.ts`), hard cuts | blur-swap transitions, eased moves, captions that rise |
| Captions | burned by libass as a subtitle track | elements on the timeline, word by word |
| Chosen by | the default | saying "animated" (`shared/intent.ts`) |
| IR v2 | draws a v2 only when `requirements()` is empty; otherwise refuses, naming `browser/hyperframes` | draws elements, overlays, transitions, caption styles, trimmed audio, video from extracted frames (ADR 0023), blocks (ADR 0022), and a video drawn through a matte with baked particles either side of it (ADR 0025) |

The browser path adopts the HyperFrames **composition contract** — every timed element is
`class="clip"` with `data-start`/`data-duration`, one paused timeline per composition on
`window.__timelines`, and no clock, dice, timer, fetch or infinite repeat anywhere. Those
rules are what make a frame a pure function of timeline time, which is what makes a
frame-by-frame render reproducible. `shared/composition/contract.ts` refuses to render a
composition that breaks them. We do **not** use their CLI: it is a separate product with
its own Chrome download and account steering, and this repo renders locally for free.

## Boundaries, machine-enforced

Documentation is advisory; agents drift from it. `.dependency-cruiser.cjs` is binding:

- `core/` may not import `stages|providers|pipeline|cli|shared|api|generated`
- `pipeline/` may not import concrete stages or providers
- a provider may import **only its own stage** (group-capture rule on the path)
- a provider may not import a sibling provider — resolve by id via `ctx.providersFor()`
- stages talk to each other through the manifest (data), never imports; type-only is allowed
- only `core/registry.ts` reads `src/generated/`
- nothing outside `core/` spawns a subprocess

## Where things do NOT go

- No `BaseProvider` / `AbstractStage`. Providers are object literals via `defineProvider`.
- No DI container. Constructors take a `deps` object; the CLI wires it in one file.
- No repository layer over Drizzle. `manifest.ts` is the one query module.
- No `utils.ts` / `helpers.ts` / `types.ts`. Banned by lint.
