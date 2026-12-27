# ai-video-studio

Narrated story video, generated end to end on one laptop. No API keys, no cloud, no
per-minute cost. A topic and a page of source notes go in; a 1080p MP4 with narration
and burned captions comes out.

Built for a **fanless 16 GB M4**, which is the constraint the whole repo is shaped
around — one heavy model resident at a time, nothing else.

![Generating](docs/images/ui-generating.jpg)

## What it produces

| | |
|---|---|
| ![Rain](docs/images/still-rain.jpg) | ![Door](docs/images/still-door.jpg) |

Both frames are generated. Neither shows an identifiable face, deliberately — see
[Faces](#faces-and-why-nobody-has-one) below.

## How it works

Seven stages (eight for a character film), each swappable by config rather than code:

```
script → beats → tts → stt → image → (lipsync) → compose → render
```

- **script** — a local LLM writes the narration, grounded against your source notes,
  then critiques and revises itself. Plain loops in a provider, no agent framework
  ([ADR 0013](docs/adr/0013-no-agentic-orchestration-framework.md)).
- **beats** — splits the script into shots and writes an image prompt for each.
- **tts** — Kokoro speaks it.
- **stt** — Whisper aligns the audio back to the text, word by word, which is what makes
  captions land on the syllable.
- **image** — images you attach are the film: every one is used, in story order, and
  nothing is generated unless you ask for more images than you gave. With none
  attached, a local model draws each beat: FLUX.2 klein
  ([ADR 0037](docs/adr/0037-klein-stills-no-clip-judge-in-hybrid.md)).
- **compose** — a pure stage emitting a `Timeline`: canvas, shots, Ken Burns rects,
  caption cues, audio tracks. No picture holds one move for longer than ~4 s: any longer
  shot becomes several continuous moves over the same image —
  push to its busiest region (edge saliency, no model), pan across, pull back to wide —
  with the voice and captions untouched (`src/shared/sub-shots.ts`).
- **ingest** — for a footage project (`--profile footage`): the clips in the run's
  `video/` folder, probed (fps, variable rate, rotation, sound) and kept untranscoded;
  compose lays them end to end, each with its own sound
  ([ADR 0023](docs/adr/0023-supplied-footage-is-a-source.md)). The browser renderer draws
  a clip from frames ffmpeg extracts, never from the browser's own seek, so a frame of
  footage is as repeatable as a still. `avs diff a.mp4 b.mp4` compares two renders frame
  by frame.
- **shots, landmarks, matte, camera** — for a footage project run under `--profile track` (or
  the `analyze` tool): each clip's cuts (PySceneDetect), its hands and body pose
  (MediaPipe Tasks) and a matte of the person (MediaPipe's selfie segmenter; SAM 2.1
  tiny is there and far slower), and — once a profile routes it, which `track` does
  not yet, pending its spike — the camera's path (a planar homography per frame, CPU
  OpenCV, no model), measured once per clip and cached, so restyling a film never re-measures
  it. A frame where no hand was found says so (`unresolved`) instead of guessing.
  `read_tracks` summarises them: when the hands are in view, when an arm reaches out,
  how much of the clip the camera was locked and where it was lost and why.
  Measurement, not generation; every model is open (Apache-2.0 / BSD-3-Clause).
- **transcribe** — for a footage project: each clip's own words, by Whisper on MLX in
  transcription mode, in source time. Then edit the clips in plain words, across two or
  more videos — "put the drone shot first", "cut the ums from the intro", "show clip 3
  in the corner of clip 2", "crossfade into the beach clip" — through the `cutter` agent:
  trim, split, reorder, delete, speed, picture-in-picture, transitions, keep or drop a
  clip's sound, and `cut_words` (fillers, silences, or the exact words). Every edit is
  applied to the film before it is staged, and refused if it changes a clip the
  instruction did not name (the preserve-set gate).
- **effects** — on a measured clip, the `effect` op places a reactive block: stars that
  scatter when the person reaches into them, some behind the person and some in front
  (the clip's matte is drawn between them). The motion is a seeded, fixed-step bake of
  our own, so a frame renders the same every time; the block only draws it
  ([ADR 0025](docs/adr/0025-measurements-are-artifacts-effects-bind-by-code.md)).
  The effect is drawn on the clip's own rectangle, so on a 16:9 clip in a 9:16 short it
  stays on the footage, and every hand in view scatters it.
  With a camera path the stars stay put in the scene as the camera pans or shakes; a
  homography is not a 3D solve, so past strong parallax the path says `unresolved` and
  the stars hold still there, with a finding that says so.
  How well it reacts and locks on real phone footage is not measured yet.
- **render** — ffmpeg turns the Timeline into an MP4; or, for an animated film, a
  browser draws it frame by frame. The Timeline has two versions
  ([ADR 0017](docs/adr/0017-timeline-ir-v2.md)): v1 is stills, and what compose emits
  today; v2 adds layers — overlays across shots, text, solids, video and block elements,
  crossfade/dip/push/blur-swap transitions, caption styles, audio in/out-points. A
  renderer that cannot draw what a film needs refuses it by name rather than flattening it.
- **lipsync** (character films only) — a drawn narrator stands beside the picture: an SVG
  puppet from `characters/` whose mouth follows the narration's loudness, closed between
  the words Whisper timed, and who gestures (wave, point, present, shrug, nod, think,
  walk) on the line the shot designer chose. A Lottie character loops instead. Drawn,
  never generated ([ADR 0014](docs/adr/0014-scope-no-generative-video.md)). Route
  `lipsync` in a profile (`character`, `mock-character`) to get one. Captions take the
  column beside the narrator, on a dark plate, on every canvas shape; the image prompts
  never describe the narrator (it is drawn over the picture, not in it).
  **Opt-in: a talking 3D presenter** (`--profile presenter`, [ADR 0026](docs/adr/0026-talking-presenter-liveportrait.md)):
  a neutral Pixar-style presenter made once per channel by `avs character sheet presenter`
  (FLUX.2-klein-4B, then edit mode for the other poses), animated per beat by LivePortrait
  on MLX (`mlx/liveportrait`, MIT code and weights) from the narration's own mouth track —
  head sway, blinks, lips. It sits square, low right, beside the captions on 16:9 and 9:16.
  Off by default until its batch eval passes; falls back to the drawn `pip`.
- **video** — **image-to-video: motion inside the picture** ([ADR 0027](docs/adr/0027-image-to-video-wan22-ti2v.md), settings [ADR 0029](docs/adr/0029-i2v-sdcpp-wan-q4-tiny-decoder.md), loop [ADR 0030](docs/adr/0030-i2v-loop-cinemagraph.md), quality [ADR 0031](docs/adr/0031-quality-plan-2.md)).
  Wan2.2-TI2V-5B as pre-quantized GGUF with the tiny `taew2_2` decoder through stable-diffusion.cpp
  (`sdcpp/wan2.2-ti2v-5b-q4`; weights Apache-2.0 + MIT, ~7.1 GB by `scripts/fetch-wan-gguf.sh`;
  sd.cpp MIT, by `scripts/build-sdcpp.sh`) turns a beat's still — generated or yours — into a
  ~2 s 480p clip (~6–9 min on this M4) with a **locked camera**, then makes it a **seamless
  cinemagraph loop** (pops softened, flicker evened, colour matched to the still, tail crossfaded
  into head, slowed 2× for long shots — never played backwards). The loop fills the **whole
  shot** and the shot's camera move is drawn on it. **One clip per picture**: beats that reuse a
  picture reuse its clip, consecutive ones merge into one shot. Before animating, qwen asks of
  each picture's description whether something **moves on its own** (smoke, fire, water,
  clouds, leaves…); after, a clip that barely moves or drifts is dropped — either way the shot
  keeps its still and camera move. The motion prompt carries no event ("lifts off") and no
  image look, since an event makes the model invent the scene after it. How much moves is yours to set:
  `--animate hero` (default — the opening shot), `all` (every shot) or `off`; in the chat,
  "animate everything", "no animation", "animate the opening", "animate shot 3" — and on a
  finished film that last one makes only that clip. Any shot the model cannot make keeps its
  still and camera move. Routed in the photo/generate profiles (`hybrid`, `hybrid-fast`,
  `fast-animated`, `vertical`, `supplied`, `character`, `presenter`); an animated film renders
  in the browser. Measured runs: [`docs/experiments.md`](docs/experiments.md).
  An animated series (`--profile animated-3d --format animated`) has every shot **painted whole, with its sound, by
  MiniMax H3** on a Colab GPU, from a prompt and the pictures in [`series/`](series/juno-and-pim/series.yaml)
  ([ADR 0043](docs/adr/0043-minimax-h3-paints-animated-shots.md), [how to run it](docs/08-running.md)).
  Its characters can also **talk to each other** (`--profile dialogue-3d`): one speaker a shot, each in a voice of their own,
  and every shot cut to its line ([ADR 0044](docs/adr/0044-characters-talk-in-h3s-own-voice.md)).
  A shot can also be made by a ComfyUI workflow, here or on Colab ([`docs/08-running.md`](docs/08-running.md)).
  The language model can answer from a Colab GPU too, and from the Mac whenever that is down.

The prompts assume no genre: an explainer, a how-to, a demo or a story is narrated as
asked, and `ollama/qwen`'s `genre` param names one when a profile wants it. A requested
length is a target (±15 %), and no image is held longer than the film check allows — a
long sentence gets two. The chat reads the shape from the words: "a YouTube Short" is
9:16, "make it landscape" re-renders 16:9 ([`docs/11-chat.md`](docs/11-chat.md)).

**Product demos — the parts, not yet a run** (plan 07 S8). `capture` clicks through a web
app with Playwright and keeps a screenshot per step plus an events file with each
target's exact box; `locate` finds "the Export button" on any screenshot by local OCR
(tesseract.js) and a pick by qwen from that closed list — or asks, for an unlabelled
icon. Three blocks — `focus-zoom`, `cursor`, `callout` — and a demo fold that puts each
click on the narration word that names it. The film rules `zoom_off_target` and
`cursor_size` check the geometry. A demo film renders once the block renderer (S5) is
merged; until then the blocks are tested in Chrome on their own.

Everything is **content-addressed**. Re-running recomputes only what actually changed;
the rest is reused from the manifest. The trace *is* the manifest
([ADR 0010](docs/adr/0010-trace-is-the-manifest.md)).

## The UI

![Pipeline](docs/images/ui-pipeline.jpg)

A reasoning-trace panel, not a progress bar. The working stage opens itself and shows
what it is doing; finished ones fold away behind *"thought for 64.1s"*. Frames appear in
the grid as they are made.

```bash
bun run ui     # http://127.0.0.1:4321; builds the page first when it is out of date
```

Renders launched from the UI run as **detached child processes** followed through their
log, so restarting the server does not kill a render in flight.

Every chat has its own address, `http://127.0.0.1:4321/#/t/<thread-id>`: reload, bookmark,
back/forward or a second tab open that chat. A chat's **⋯** menu has **Copy link** and
**Debug this chat**.

When the editor agent takes a vague instruction ("the middle drags"), its turn
**streams**: each tool call appears as it is chosen, a refusal shows its code with the
next attempt beneath it, and a reload replays the same turn from the recorded calls
([`docs/11-chat.md`](docs/11-chat.md)).

## Debugging a chat

Paste a chat's link, or its `thr_…` id:

```bash
bun run src/cli/index.ts chat "http://127.0.0.1:4321/#/t/thr_…"   # or --json
```

One report from what was recorded: every turn (what was said, attachments, how the studio
replied), every run the chat started (each stage's provider, counts, time, errors and notes,
failed tool calls, the output file), and a **problems** section last — refused turns, failed or
interrupted runs, stage errors, attachments that are not uploads of that chat, missing outputs.
The same facts are `GET /api/threads/<id>/debug` (`?format=text` for the report). Deeper:
`avs explain <run>`, `avs timeline --run <run>`, `runs/<run>/run.log`.

## Editing

A render takes minutes; wanting one shot longer should not cost another one.

```
make shot 2 seven seconds      →  retime
cut shot 4                     →  removes it, closes the gap
shot 6 zoom in                 →  Ken Burns preset
animate shot 3                 →  image-to-video on that shot only
in shot 2 change "forgot" to "lost"
```

Instructions become **typed, validated edits** — never a free-form mutation of the
timeline — and are applied inside the compose fold, so narration and captions stay in
sync. An edit recomputes compose and render only; everything upstream is reused — except
`animate`, which also makes that one shot's clip.

**Motion graphics** are blocks — a title card, a lower third, a list, a counting
figure, a quote, a bar chart — that an edit names and fills with typed values
(`overlay`, `title`); a model never writes their HTML. Six ship in
`compositions/blocks/`, each gated by `bun run blocks:check` and drawn by the browser
renderer ([ADR 0022](docs/adr/0022-blocks-a-model-fills-and-never-writes.md)).

History is an append-only content-addressed DAG, so you can **branch, go back, and come
forward again**. Stepping back to a state you have already rendered is a cache hit, not
a re-render. See [`docs/10-editing.md`](docs/10-editing.md).

## Quick start

```bash
bun install
bun run sidecar:install          # uv venv for the Python MLX sidecars
brew install ffmpeg-full         # needs libass for burned captions
ollama pull hf.co/unsloth/Qwen3.5-35B-A3B-GGUF:UD-IQ4_XS      # the brain, 17.5 GB (start.sh does these three lines)
ollama cp hf.co/unsloth/Qwen3.5-35B-A3B-GGUF:UD-IQ4_XS qwen3.5-35b-a3b
ollama pull nomic-embed-text

bun run demo:mock                # seconds, no models — proves the wiring
bun run demo:fast                # a real MP4
```

```bash
bun run src/cli/index.ts run fixtures/spiderman \
  --profile hybrid-fast --format long --project mine --minutes 4
```

## Profiles and formats

Routing is **data**. A profile maps each stage to an ordered provider chain; a format is
just a canvas.

```yaml
# profiles/hybrid-fast.yaml
route:
  image:  [hybrid/photo-or-generate]
  render: [ffmpeg/kenburns]
providers:
  mlx/flux2-klein: { steps: 4, genScale: 0.67 }
  ffmpeg/kenburns: { crf: 28, fit: blur }
```

| Profile | What it is |
|---|---|
| `mock` | seconds, no models — the wiring test |
| `fast` | fixture script, real voice and images |
| `hybrid-fast` | 1280×720 generation upscaled — ~2× faster per frame |
| `hybrid` | full 1920×1080 |
| `vertical` | 9:16 |

Formats: `long` 1920×1080 · `short` 1080×1920 · `demo` 960×540.

A channel's look is one file, `brands/<id>.yaml` — name, colours, faces (vendored OFL
Poppins and Inter), caption style — named by a profile as `browser/hyperframes: { brand: <id> }`.
**Captions are off unless you ask.** "make a reel about … with captions" makes it with them;
"add captions" and "remove captions" later render it again and reuse everything else. A recipe
that always wants them says `captions: on`. The neutral kit's captions are **white words, no box** (`pop`): two to four Shorts-sized words
in heavy black-outlined type, the word being spoken growing to 110 %; `pill` (a rounded pill
behind the spoken word) and `plate` (a dark plate behind the line) are the other presets, and `bun run caption:preview`
burns all three onto real frames in seconds. On a 9:16 canvas they stay above a
Short's bottom quarter and left of its button rail, and beside a narrator or presenter,
never across it — on both render paths, from one layout: `browser/hyperframes` draws them,
`ffmpeg/kenburns` burns the same through libass (its `captionMode` overrides the kit's).
A picture whose shape is not the canvas's — a supplied 4:3 photo, a landscape still in a
Short — is drawn whole over a blurred cover of itself rather than cropped to its middle.

## Things worth knowing

**Faces, and why nobody has one.** A diffusion model cannot be asked for a *specific*
person, so fourteen shots of "a young man" are fourteen different men — a continuity
error in a film about one person. Generated shots are therefore framed away from the
face: from behind, in silhouette, cropped at the shoulders, as hands. Identity
conditioning (FLUX Kontext) is the real fix and is not built; its q4 weights are 9.62 GB
and would not fit the memory budget.

**Language is a property of the run**, not of one provider. Script, voice and captions
read it from the same place. Whisper detects per clip and will put Chinese into an
English video otherwise — it did exactly that, once.

**Kokoro speaks eight languages** (`en fr ja zh es hi it pt`). Scripts can be written in
far more. Asking for one it cannot speak warns loudly before generating any audio
rather than quietly narrating Bengali in an American accent.

**Hindi reels speak your own words** (ADR 0032). The 7B this was built on wrote poor Hindi (the brain has not been tried), so the model writes
none: `make a hindi reel about <topic> with this narration: "<your Hindi>"` speaks your
lines verbatim, one image per sentence, with qwen writing only the English picture
prompts. From the CLI, put the lines in `<fixture>/narration.txt`; Devanagari makes the run
`hi` (or pass `--language`). Captions are your words, drawn in the vendored Noto Sans
Devanagari in both renderers.
The Hindi voice is **Maya 2 Native, "Ritvik"** (Apache-2.0; its Mimi codec is CC-BY-4.0, see
`sidecars/NOTICE.md`): lines spoken three to a call, each call checked by whisper and asked again
if a line was dropped, then cut back into one clip per shot. English stays Kokoro `af_heart`.

**Generation cost is superlinear in pixels.** 0.52 MP takes ~24 s; 2.07 MP takes ~180 s.
Four times the pixels, seven and a half times the time — which is why `genScale` exists.

**The film is checked three ways, and each says what it did not look at.** The Timeline
(timing, pacing, captions), the page as Chrome draws it (clipped or overlapping text,
contrast, blank frames) and the rendered file (size, frame rate, length, sound, decodes
end to end). Every rule is `passed`, `failed` or `not_run`; see `docs/08-running.md`.

## Layout

```
src/core/        hashing, manifest, timeline, governor, sidecar
src/stages/      the seven stage kinds
src/providers/   one directory per stage; generated, never hand-written
src/pipeline/    topological run loop
src/api/         Hono server, SSE, run supervisor
ui/              Vite + React + Tailwind + shadcn
sidecars/        Python MLX: Kokoro, Whisper, FLUX
profiles/        routing, as data
characters/      narrators: rig.svg + rig.yaml (or a Lottie), checked on load; a portrait rig's sheet/
docs/adr/        decisions already argued through
```

## Working on it

```bash
bun run check    # typecheck, lint, boundaries, conventions, generators, db, tests
```

To measure an agent: `bun run eval edit --caller oracle` (must be 100 %), then
`bun run eval edit --repeat 5` for the model's spread — see `docs/08-running.md`.

Nine gates. Read [`AGENTS.md`](AGENTS.md) first, then [`CLAUDE.md`](CLAUDE.md) — it
carries the operating rules, each one attached to the mistake that produced it.

Providers and stages are **generated**, never hand-created:

```bash
bun run gen:provider <stage> <name>
bun run gen:stage <kind>
```

Hand-creating one silently skips the registry entry, the test stub and the module
augmentation, after which the stage quietly is not typed.
