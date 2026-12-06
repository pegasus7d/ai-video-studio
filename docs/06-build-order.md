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

- `core/`: `stage-kinds`, `provider`, `stage`, `hash`, `sidecar`, `db/schema` + `manifest`
  (put/find/isFresh only), `config/*.schema` (profile + format), `timeline`.
  Governor is a plain async mutex. No thermal, no fallback chains — take the first entry.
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
- tsconfig strict set, eslint (`no-explicit-any`, `max-lines: 200`),
  `.dependency-cruiser.cjs`, and `bun run check` tying them together
- `plopfile.ts`: `gen:provider` first (used far more than CRUD), then `gen:registry`,
  `gen:docs`, `gen:check`, then `gen:stage`
- Contract tests + golden tests for the stages that now exist
- `avs trace`, `run_artifacts`, `stage_runs`
- Remaining docs (02, 03, 04, 05, 07, 08, 09) **written against working code**
- Router fallback chains; real Governor (budget, eviction, Ollama `keep_alive: 0`)

---

## Phase 2 — features, each via a generator

LLM `script`/`beats` providers + `styles/` · thermal pacing · `redo --from-run` +
`compare` · `bench` + `benchmarks/` · short-vertical format + `compositions/` +
`render/hyperframes` + `hybrid` · `music` stage · Hono API + `gen:crud` · Wan video ·
upscale · `quality-paid.yaml`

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

**Phase 0, not started.** Repo contains `.gitignore`, `AGENTS.md`, and the intent docs
(`00`, `01`, `06`, `adr/`, `experiments.md`). No code.

Docs `02`, `03`, `04`, `05`, `07`, `08`, `09` are intentionally absent — they describe code
that does not exist, and writing them now would produce fiction the first commit
contradicts. They are Phase 1 deliverables.
