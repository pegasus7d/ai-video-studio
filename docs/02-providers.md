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

## Registered providers

<!-- BEGIN GENERATED: bun run gen:docs -->

| Stage | Provider | Backend | RAM | Heavy | Quality | Version |
|---|---|---|---|---|---|---|
| `script` | `fixture` | fixture | — | no | 0.5 | 1.0.0 |
| `script` | `ollama/qwen` | ollama | 4.8 GB | **yes** | 0.7 | 1.0.0 |
| `beats` | `naive` | fixture | — | no | 0.4 | 1.0.0 |
| `beats` | `ollama/qwen-beats` | ollama | 4.8 GB | **yes** | 0.7 | 1.0.0 |
| `tts` | `mlx/kokoro` | mlx | 0.6 GB | no | 0.75 | 1.0.0 |
| `tts` | `mock/tts` | mock | — | no | 0.1 | 1.0.0 |
| `stt` | `mlx/whisper-small` | mlx | 1.2 GB | no | 0.8 | 1.0.0 |
| `stt` | `mock/stt` | mock | — | no | 0.1 | 1.0.0 |
| `image` | `hybrid/photo-or-generate` | mock | — | no | 0.9 | 1.0.0 |
| `image` | `local/folder` | fixture | — | no | 0.9 | 1.0.0 |
| `image` | `mlx/flux2-klein` | mlx | 6.5 GB | **yes** | 0.85 | 1.3.0 |
| `image` | `mock/image` | mock | — | no | 0.1 | 1.0.0 |
| `compose` | *(pure stage — no provider)* | — | — | — | — | — |
| `render` | `ffmpeg/kenburns` | ffmpeg | 0.5 GB | no | 0.7 | 1.1.0 |
| `render` | `mock/render` | mock | — | no | 0.1 | 1.0.0 |

14 providers across 7 stages.

RAM is measured, not estimated — see `07-conventions.md`. `heavy` means at
most one resident at a time, which the Governor enforces.

<!-- END GENERATED -->
