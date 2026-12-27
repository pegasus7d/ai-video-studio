# 04 — Config

*Profiles and formats. The two seams that are data, not code — adding either never
touches `src/`.*

```
profiles/*.yaml   which model runs where
formats/*.yaml    what shape comes out
```

```bash
avs run fixtures/demo --profile voiced --format demo
```

---

## Profiles

A profile answers one question per stage: **which provider, and with what settings.**

```yaml
id: base

route:
  script: [fixture]
  beats:  [naive]
  tts:    [mlx/kokoro, mock/tts]
  stt:    [mlx/whisper-small, mock/stt]
  image:  [mlx/flux2-klein]
  video:  [none]
  render: [ffmpeg/kenburns]

providers:
  mlx/kokoro:
    voice: af_heart
    speed: 1.0
  mlx/flux2-klein:
    modelPath: mflux-community/flux2-klein-4b-mflux-q4
    steps: 4
```

`animate: off | hero | all` (default `hero`) is how much of a film is image-to-video
(ADR 0027) wherever `video` routes a tool that animates a still; `avs run --animate` overrides it
per run. The shipped profiles route none, so their films are stills or painted shots; `comfy/workflow` can be one.

`route` maps a stage to an **ordered chain**. `providers` holds each provider's own
settings block, validated by that provider's `params` schema — which is why this schema
leaves the values `unknown` and the provider decides.

### How a chain is walked

1. Try each provider in order.
2. A provider whose `isAvailable()` says no is **skipped**, its reason printed, and the
   next one tried.
3. Units a provider **fails** are retried by the next provider as a **second pass** over
   what is left — never inline per unit. ADR 0004: swapping models per unit is forbidden
   by the memory budget, so the worst case stays two load/unload cycles per stage.
4. **`none` terminates the chain.** `[comfy/workflow, none]` means "try it, otherwise
   ship without video" (ADR 0014). It does not mean "skip to whatever is listed after".
   Units nothing in such a chain could make are shipped without — a `stage:note`, not a
   failure — so `video: [comfy/workflow, none]` with no server is a still film.
   A chain with no `none` still fails what it could not make.

A stage with an empty chain, or one routed only to `none`, is skipped entirely.

### `compose` is absent by design

It is a pure stage with no provider (ADR 0005). Routing it would be meaningless.

### Settings are part of the artifact identity

`providers:` values are hashed into `paramsHash`. Change `steps: 4` to `steps: 6` and
exactly the units that depend on it regenerate — nothing else. That is also why an
unknown key is an error rather than being ignored: a typo would otherwise silently route
you to a default while looking like it had taken effect.

### The profiles that ship

| Profile | Models | ffmpeg | Use |
|---|---|---|---|
| `mock` | none | no | what CI runs; the whole pipeline in ~0.1s |
| `fast` | none | **yes** | watchable output in ~1s, no weights |
| `voiced` | TTS + STT real | yes | hear it without paying for images |
| `base` | voice, captions, FLUX | yes | a fixture's script with real voice and pictures |
| `hybrid`, `hybrid-fast` | all real | yes | narrated films; the chat uses `hybrid-fast` |
| `animated-3d`, `dialogue-3d` | all real, H3 on Colab | yes | animated films |
| `footage` | Whisper | yes | your own clips |

The rest are in `08-running.md`.

`mock` deliberately needs no ffmpeg, so CI runs on a bare machine. The playable-MP4 gate
is `bun run demo` on `base`, not on `mock`.

---

## Formats

A format is the output shape.

```yaml
id: long
canvas:
  width: 1920
  height: 1080
  fps: 30
container: mp4
```

`canvas` reaches providers as `ctx.request.canvas` and becomes the Timeline's canvas, so
it drives both what the image stage asks for and what the renderer encodes.

**Dimensions are not always honoured verbatim.** FLUX rounds both down to a multiple of
16, so a 1080-high canvas yields 1088-high images. That is fine — the renderer scales —
but the provider records what it *produced*, not what was asked for, so do not be
surprised when the manifest disagrees with the format.

| Format | Canvas | For |
|---|---|---|
| `long` | 1920x1080 | the main output |
| `short` | 1080x1920 | vertical, 9:16 |
| `animated` | 1080x1920 at 24 fps | films painted by H3 |
| `demo` | 960x540 | renders in seconds while iterating |

Both `short` dimensions are multiples of 16, so neither ffmpeg nor FLUX rounds them.

### `fit`: how an image meets a canvas of a different shape

`ffmpeg/kenburns` takes `fit`, and the default is wrong for supplied photographs:

| `fit` | Behaviour |
|---|---|
| `cover` | crops to fill — right for generated images already at canvas size |
| `contain` | letterboxes |
| `blur` | fits the image, fills the margins with a blurred enlargement of itself |

`cover` plus a Ken Burns push beheaded a portrait on a 16:9 canvas. For supplied photos,
and for anything vertical, use `blur`.

---

## Adding one

Both are data. Drop in a YAML file and name it with `--profile` or `--format`; there is
nothing to register and no code to change. That is the whole point of the seam.

Validation lives in `core/config/profile.schema.ts`. Both schemas are `strictObject`, so
an unknown top-level key is an error rather than silently ignored.

---

## Recipes

A recipe is a profile the chat, the Workflow panel or `avs recipe edit` has changed (ADR 0045). It has one more key,
`wires`, which says what each step reads where that differs from the default. Saved ones live in `recipes/<id>.yaml` and are
named like a profile: `--profile <id>`, or `use the <id> recipe` in the chat.

```bash
avs recipe show animated-3d
avs recipe edit animated-3d --as one-take "set sdcpp/minimax-h3 takes=1"
avs recipe estimate one-take --minutes 0.5
```
