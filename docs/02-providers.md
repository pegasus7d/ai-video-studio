# 02 — Providers

*Read this before adding or changing a model. For the seam it plugs into, see
`01-architecture.md`; for the rules it must follow, `07-conventions.md`.*

A provider is one model behind one stage. It knows its own stage and nothing else —
not the pipeline, not another provider, not which profile routed to it.

```bash
bun run gen:provider --stage tts --id mlx/kokoro-v2 --backend mlx --ram 1
```

Never hand-create one. The generator emits the implementation, the test stub and the
registry entry together; hand-writing skips one and the one you forget fails quietly.

---

## The contract

```ts
interface Provider<K extends StageKind, P> {
  meta: ProviderMeta & { stage: K };
  params: ZodType<P>;
  isAvailable(): Promise<Availability>;
  weights?(params: P): ReadonlyArray<string>;
  load?(ctx: RunContext): Promise<void>;
  unload?(): Promise<void>;
  run(units, params, ctx): AsyncIterable<UnitResult<StageOut<K>>>;
}
```

### `run()` takes the whole batch and yields per unit

This is the load-bearing one (ADR 0004). It makes batch-by-model a kernel property
rather than each provider's problem, and gives crash-safe persistence for free: a
`kill -9` at image 117 of 180 loses image 117 and nothing else.

Yield as each unit finishes. Do not collect and return at the end — that throws away the
property the shape exists for. It is not theoretical: a run that died at compose had
already persisted all 8 TTS and 8 STT artifacts, so the retry reused them and finished in
1.2s instead of re-running both models.

An **empty batch must yield nothing and must not load the model**. A fully-reused stage
should not pay a 4 GB load for zero units; the contract suite enforces this.

### `meta.ramGB` is the Governor's only input

Measure it, do not guess. For MLX use `mlx.get_peak_memory()` — RSS is useless, because
MLX allocates through unified memory and `ps` gave a 50x spread across one generation.
Measure at the resolution the `long` format actually uses, not the demo's.

`heavy: true` means "at most one of these resident at a time". On 16 GB that is the
difference between a clean refusal and thrashing.

### `meta.version` participates in freshness

Bump it when output changes for identical input. Artifacts recorded by the old version go
stale and regenerate, which is exactly what you want after fixing a bug in what the
provider records.

### `isAvailable()` is called before a lease is spent

Return a reason that names the fix:

```ts
{ ok: false, reason: `${bin.path} has no libass; burned captions need \`brew install ffmpeg-full\`` }
```

A chain skips an unavailable provider and tries the next, printing that reason. A vague
one wastes it.

### `weights()` lets `avs doctor --fetch` pre-pull

Return the repo ids this provider loads, given its params. A first render should be a
render, not a silent multi-GB download.

---

## Params

`params` validates this provider's block under `providers:` in a profile. Use
`z.strictObject` with defaults for everything: a profile may omit the block entirely, and
an unknown key should fail loudly rather than be silently ignored — a typo in a profile is
otherwise invisible. Both are enforced by the contract suite.

Params are hashed into the artifact identity, so changing one invalidates exactly the
units it affects.

---

## Python sidecars

MLX models run as Python CLIs, spawned **once per batch** (ADR 0002). One spawn per image
would reload FLUX ~180 times per render.

- Jobs arrive as JSONL on stdin; events leave as JSONL on stdout.
- **stdout carries only protocol lines.** `_proto.py` captures the real stdout at import
  and rebinds `sys.stdout` to stderr, because library code cannot be trusted with this —
  mlx_audio prints "Creating new KokoroPipeline" straight to stdout and corrupted the
  stream.
- Log *before* the slow thing. A log line after a heavy import leaves a stuck import
  indistinguishable from a hung process.
- Only `core/sidecar.ts` may spawn. `streamJsonl` yields events as they arrive.

---

## Boundaries

Machine-enforced by `.dependency-cruiser.cjs`:

- a provider may import **its own stage only**
- a provider may **not** import a sibling provider — resolve by id through
  `ctx.providersFor()` (ADR 0005)
- nothing outside `core/` spawns a subprocess

---

## A provider need not generate

The image stage is a seam, not a mandate to synthesise. `local/folder` uses photographs
you supply, because a diffusion model cannot produce a specific person — asked for a
named character it returns a generic figure. Use photographs where identity matters and
generate where it does not.

`mlx/flux2-klein` also takes `referenceDir`, which switches it to img2img: the supplied
still carries the subject, the beat's shot description carries the treatment.
It reads every image it makes back with OCR, and regenerates once with the next seed
any that reads two or more words: FLUX cannot spell (`src/shared/no-text.ts`).

## Policy providers

`hybrid/photo-or-generate` chooses per beat and delegates. It resolves its siblings
through `ctx.providersFor()` and never imports one (ADR 0005) — importing would
hard-wire the choice the profile exists to make.

It partitions the batch **once** and runs each group as a single batch, because ADR 0004
forbids swapping models per unit.

Its `dir` is the run's own images (`<fixture>/images/`, which `withFixtureImages`
writes in), never a folder fixed in a general profile: a rocket film matched against
five Spider-Man portraits found 0 photos, correctly, and was one "young man alone" beat
away from a Spider-Man face. With no photos it generates every beat and says so once.

Two matching strategies:

| `match` | How |
|---|---|
| `lexical` | filename against beat text; free, deterministic |
| `embedding` | cosine similarity between the beat and each image's sidecar `.txt`, via `nomic-embed-text` |

Embedding is the primary tier in the retrieval literature (Clips2Story, VideoRAG);
lexical is the documented fallback. Measured on a real fixture: character beats score
0.72–0.78 and route to photographs, a scene beat scores 0.52 and is generated.

## A subject drawn over the picture

`blender/subject-loop` (ADR 0033) is the `video` provider for a shot that carries a `subject`,
which `ollama/qwen-beats` picks when its `subjects` param is on. It declines every other shot,
so the chain goes on to Wan or to the still. It needs Blender 5.2
(`AVS_BLENDER_BIN`, else `Blender.app` in either Applications folder) and every file in
`models/blender/assets.yaml`; `isAvailable()` lists all that is missing. Without them the
beats step casts nothing and the film is a `hybrid-fast` one. Rendered loops are kept in
`.cache/blender/` by content; deleting that folder only costs the renders.

## A shot painted whole

`sdcpp/minimax-h3` (ADR 0043) is the `video` provider for a shot that carries `refs`: the prompt and pictures that
`ollama/h3-shots` wrote from a series bible. It declines every other shot. `scripts/h3.sh` is all it calls; that finds
the GPU (`scripts/gpu.sh`: Colab, then the Mac). Exit 75 means none had one, and then the shots left are not asked
for either. What it painted is kept by content in `.cache/h3/`, so a film that fails late does not pay twice.
`series/place` gives such a shot its still, the picture of its place, because the clip covers it.

## A ComfyUI workflow

`comfy/workflow` (ADR 0041) is a `video` provider whose model is a file: `workflow` names an API-format JSON in `workflows/comfy/`,
and `frames`, `fps` and `size` say what to ask it for. It animates a shot's still, as `sdcpp/wan2.2-ti2v-5b` does, makes the same seamless loop and
applies the same check; it declines 3D shots. The workflow file's hash is part of a clip's identity, so editing the file remakes
the clips. No profile names it, and its Wan2.2 clips have not yet passed the check (`docs/experiments.md`, `comfy`). `src/shared/comfy.ts` is the client; `docs/08-running.md` has the setup.

## The finish of a chosen clip

`comfy/finish` (ADR 0042) is the `finish` stage's provider. For each clip the film kept it runs two workflow files: `upscale` (default `h3-upscale.json`, to
about `megapixels` million pixels, default 0.8) and `look` (default `film-look.json`). Either can be `false`. The upscale runs only where `AVS_COMFY_URL` names a GPU
server; the look runs on a CPU. compose plays the finished clip, or the clip as it was. No profile routes it yet: add `finish: [comfy/finish, none]`.

## Generated text is checked against its sources

`shared/grounding.ts` reports proper nouns and figures that appear in narration but
nowhere in the notes, then the provider makes one targeted revise pass. It is a smoke
alarm, not a fact checker: it cannot see a wrong relation between two supported terms.

Every LLM exchange is recorded — `avs trace --llm --full` shows the prompt and response
for each step. That is how a revise pass was caught rewriting "Four years" as "Three
years".

## Registered providers

<!-- BEGIN GENERATED: bun run gen:docs -->

| Stage | Provider | Backend | RAM | Heavy | Quality | Version |
|---|---|---|---|---|---|---|
| `script` | `fixture` | fixture | — | no | 0.5 | 1.1.0 |
| `script` | `ollama/qwen` | ollama | 4.8 GB | **yes** | 0.7 | 1.8.0 |
| `beats` | `naive` | fixture | — | no | 0.4 | 1.1.0 |
| `beats` | `ollama/h3-shots` | ollama | 11 GB | **yes** | 0.8 | 1.0.0 |
| `beats` | `ollama/qwen-beats` | ollama | 4.8 GB | **yes** | 0.7 | 1.12.0 |
| `ingest` | `ffmpeg/probe` | ffmpeg | — | no | 1 | 1.1.0 |
| `camera` | `mock/camera` | mock | — | no | 0.1 | 1.0.0 |
| `camera` | `opencv/planar` | python | 0.3 GB | no | 0.5 | 1.0.0 |
| `tts` | `mlx/kokoro` | mlx | 0.6 GB | no | 0.75 | 1.1.0 |
| `tts` | `mlx/maya2` | mlx | 7.5 GB | **yes** | 0.9 | 1.1.0 |
| `tts` | `mock/tts` | mock | — | no | 0.1 | 1.0.0 |
| `stt` | `mlx/whisper-small` | mlx | 2 GB | no | 0.8 | 1.2.0 |
| `stt` | `mock/stt` | mock | — | no | 0.1 | 1.0.0 |
| `image` | `hybrid/photo-or-generate` | mock | — | no | 0.9 | 1.5.0 |
| `image` | `local/folder` | fixture | — | no | 0.9 | 1.1.0 |
| `image` | `mlx/flux2-klein` | mlx | 6.5 GB | **yes** | 0.85 | 1.4.0 |
| `image` | `mock/image` | mock | — | no | 0.1 | 1.0.0 |
| `image` | `series/place` | fixture | — | no | 0.5 | 1.0.0 |
| `music` | `ffmpeg/bed` | ffmpeg | — | no | 0.4 | 1.1.0 |
| `music` | `mlx/ace-step-1.5` | mlx | 13 GB | **yes** | 0.8 | 1.0.0 |
| `transcribe` | `mlx/whisper-asr` | mlx | 1.2 GB | no | 0.8 | 1.0.0 |
| `transcribe` | `mock/transcribe` | mock | — | no | 0.1 | 1.0.0 |
| `lipsync` | `envelope/rms` | ffmpeg | — | no | 0.5 | 1.0.0 |
| `lipsync` | `mlx/liveportrait` | mlx | 2.5 GB | **yes** | 0.7 | 1.0.0 |
| `landmarks` | `mediapipe/tasks` | python | 0.4 GB | no | 0.7 | 1.0.0 |
| `landmarks` | `mock/landmarks` | mock | — | no | 0.1 | 1.0.0 |
| `matte` | `mediapipe/selfie` | python | 0.4 GB | no | 0.5 | 1.0.0 |
| `matte` | `mock/matte` | mock | — | no | 0.1 | 1.0.0 |
| `matte` | `sam2/tiny` | python | 4.5 GB | **yes** | 0.8 | 1.1.0 |
| `motion` | `ollama/qwen-ambient` | ollama | 4.8 GB | **yes** | 0.6 | 1.1.0 |
| `video` | `blender/subject-loop` | blender | 3 GB | **yes** | 0.6 | 1.0.0 |
| `video` | `comfy/workflow` | comfy | 20 GB | **yes** | 0.6 | 1.0.0 |
| `video` | `sdcpp/minimax-h3` | sdcpp | 11 GB | **yes** | 0.95 | 1.0.0 |
| `video` | `sdcpp/wan2.2-ti2v-5b-q4` | sdcpp | 6 GB | **yes** | 0.7 | 2.5.0 |
| `finish` | `comfy/finish` | comfy | 6 GB | **yes** | 0.8 | 1.0.0 |
| `compose` | *(pure stage — no provider)* | — | — | — | — | — |
| `judge` | `ollama/qwen3-vl` | ollama | 7.5 GB | **yes** | 0.8 | 1.1.0 |
| `render` | `browser/hyperframes` | browser | 0.8 GB | no | 0.85 | 2.13.0 |
| `render` | `ffmpeg/kenburns` | ffmpeg | 0.5 GB | no | 0.7 | 1.11.0 |
| `render` | `mock/render` | mock | — | no | 0.1 | 1.1.0 |
| `shots` | `ffmpeg/scene` | ffmpeg | — | no | 0.5 | 1.0.0 |
| `shots` | `pyscenedetect/content` | python | 0.3 GB | no | 0.7 | 1.0.0 |

41 providers across 19 stages.

RAM is measured, not estimated — see `07-conventions.md`. `heavy` means at
most one resident at a time, which the Governor enforces.

<!-- END GENERATED -->
