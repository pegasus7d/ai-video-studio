# Plan 02 — Animation: the capability that proves the seams

*Plan only. Nothing here is built. Assumes `01-agents.md` (the fourth seam, the prompt
manager, the eval discipline). ADRs here are numbered 0017 upward; 0016 is in plan 01.*

**Written against:** commit `8acb995`; `src/core/timeline.ts` v1; `src/shared/composition.ts`
(never rendered by anything); `src/providers/render/ffmpeg-kenburns.ts` 1.2.0;
`~/Desktop/hyperframes-reference` at 0.10.15 (`skills/hyperframes/references/format.md`
is the contract); `~/Desktop/openmotion-reference` pinned to HyperFrames 0.9.7.

---

## 0. The decision in one paragraph

"Animated" on this machine means **programmatic motion over generated stills, rendered by
a browser we drive ourselves**: layered elements, transitions that are more than a cut,
animated captions and kinetic titles, deterministic per-frame seeking of a paused GSAP
timeline, frames piped to ffmpeg. It does not mean generating video with a model (ADR 0014
stands: that is a memory argument and nothing here changes it). We adopt the HyperFrames
*composition contract* verbatim where it governs determinism and timing, so their 450
registry blocks stay usable as source, and we drop everything that is a product rather than
a format: the CLI, the Studio, the account. The Timeline IR goes to **v2** with elements,
transitions, a caption track and an audio out-point, with v1 still parsing and still
rendering byte-for-byte. The person's words decide: "make an animated video about X"
animates, "make a video about X" renders exactly as today, and "make it animated" is an
edit in the DAG. **Slice 1** is the browser renderer rendering a v1 timeline with
animated caption groups — a video the ffmpeg path cannot make, on screen in one sitting.

---

## 1. What "animated" means here — the options, costed

Costs are estimates for a 16 GB fanless M4 and must be measured in the slice that builds
each one (`docs/experiments.md` row required). "s/s" is seconds of wall clock per second
of output video; the ffmpeg path today is roughly 0.3–0.6 s/s at 1080p (zoompan over
pre-scaled stills) and FLUX is ~24 s per image at 0.52 MP.

| Option | Produces it | Renders it | Cost | Fits 11 GB? | Verdict |
|---|---|---|---|---|---|
| **A. Motion graphics over stills** — layered picture + title + lower third + overlay, each with its own tween; Ken Burns on a wrapper; opacity/blur/transform only | compose (IR v2) from Direction + beats | browser renderer | ~1–2 s/s at 1080p (screenshot ~30–60 ms/frame + PNG pipe + x264); ~0.4 s/s at 540p | yes: headless shell ~0.4–0.8 GB, never resident beside FLUX (render runs after image) | **slice 1–2** |
| **B. Kinetic typography and animated captions** — word pop / blur-in / karaoke highlight / chapter title cards from the script's section headings | compose from word timings (already have them) + Direction | browser | no model cost; same s/s as A | yes | **slice 1 (captions), slice 4 (titles)** |
| **C. Transitions** — crossfade, dip-to-black, push, blur-swap, iris; 0.25–0.6 s | compose (IR v2 `transitionIn`) | browser; ffmpeg refuses honestly | no model cost | yes | **slice 2** |
| **D. 2.5D parallax** — depth map per still, layers displaced by a shader as the camera moves | a `depth` stage (Depth-Anything-V2-small, ~100 MB, MLX or CoreML; ~0.5–1.5 s/image) + browser WebGL | browser | +1 s/image once; render ~2–3 s/s | yes (light provider) | **slice 5, after an experiment**: edge artefacts on faces are the known failure |
| E. Animated backgrounds, particles, lighting passes | GSAP + canvas with a seeded PRNG | browser | cheap | yes | **available as elements in A**, used sparingly: the HyperFrames "defaults that look generated" list bans exactly this as decoration |
| F. SVG/vector animation, sprite sheets | needs vector or sprite assets; FLUX makes rasters; potrace gives flat blobs | browser | asset cost unknown | yes | **declined for now**: no asset source; revisit if a vector image provider exists |
| G. Puppet/cutout character animation | a rigged character (parts, pivots, keyed states) | browser (HF `types/character.md` shows the rig as parameters over time) | authoring, not compute | yes | **declined**: this product has no character; the genre is stills over narration |
| H. Local generative video | a 1.3–22B video model | — | 28 h for 15 min; does not fit | **no** | **ADR 0014 stands** |
| I. Things the repos do that were not asked about | freeze-frame dressing (`registry/blocks/freeze-frame-dressing`), dip cut (darken 40% for 3 frames before a hard cut), "reads" windows per shot, `*.motion.json` assertions, `snapshot --review` contact sheets, hand-drawn "boil" via `Math.floor(t*12)`-seeded jitter | compose / renderer / tests | browser | negligible | yes | dip cut and reads → slice 2; motion assertions → our golden tests (§4.5); contact sheets → `/frames` already does this; boil → never, no drawn art |

**Recommendation, slice 1: A+B on the existing v1 IR** — the browser renderer rendering
today's Timeline with Ken Burns parity and caption *groups* that animate (one group
visible at a time, word pops on the Whisper timings). Why this and not transitions first:
it needs **no IR change**, so it is the cleanest test of the renderer seam (ADR 0005's
standing test: "one provider file plus compositions"); it ends with a video that could
not be made before (ffmpeg's ASS karaoke cannot blur-in or pop); and it produces the s/s
number everything after depends on. Transitions need IR v2 and are slice 2.

---

## 2. What the two reference repos gave us, idea by idea

### 2.1 HyperFrames: the contract we adopt, and what we drop

The format (`skills/hyperframes/references/format.md`, the 12-point contract in
`SKILL.md`) is the valuable part, because it is exactly what makes frame-by-frame
rendering reproducible. We own the renderer; we adopt the contract so a registry block
(`~/Desktop/hyperframes-reference/registry/blocks/*`) can be dropped into `compositions/`
as source and still work.

**Adopted verbatim** (our compositions obey these, and `compositions:check` in slice 1
lints them):

1. Every timed element has `class="clip"`, `data-start`, `data-duration` in seconds, shows
   over `[start, start+duration)`; paint order is `z-index`; `data-track-index` is only an
   editor lane.
2. The root's `data-duration` is the video's length; overrun is cut, early end holds.
3. One **paused** GSAP timeline per composition, registered **after** its tweens at
   `window.__timelines["<data-composition-id>"]`.
4. **Determinism:** no `Date.now()`, no unseeded `Math.random()`, no network, no timers, no
   `repeat: -1`; everything visible is a function of timeline time. We extend this: no
   CDN — GSAP is vendored at `compositions/vendor/gsap.min.js` (OpenMotion does the same
   with `assets/gsap.min.js`), and `compositions:check` fails on any `http(s)://` in a
   composition.
5. Never tween `display`/`visibility`/`autoAlpha` on a `.clip`; animate a child. Nested
   layers hide with `autoAlpha`.
6. No CSS `transform` on an element GSAP transforms; set start states in `fromTo`; animate
   transforms and opacity, never `left/top/width/height`.
7. Scene files inside `<template>`, root styled as `#root`, `inset: 0`, ids unique and
   prefixed (`#intro-title`), `fromTo` not `from` inside a scene.
8. Media: every `<audio>` has an `id`; `<video>` is `muted` or `data-has-audio="true"`;
   `data-media-start`, `data-volume`, `data-fade-in/out` as their names.
9. The seek protocol: `hf-seek` CustomEvent with `e.detail.time` for canvas/WebGL
   elements; `renderAt(t)` derives state from `t` alone.
10. Layout opt-out attributes (`data-layout-allow-overflow` and friends) and `data-hold`,
    `data-beat`, `data-no-timeline` — honoured by our lint where we implement the check,
    ignored otherwise, never errors.

**Dropped** (product, not format): `npx hyperframes` anything; Studio and the desktop
app; `hyperframes.json`, `data-composition-variables` as an editing surface (we keep the
attribute parse-tolerant so blocks mount, but our variables come from the Timeline);
bundled-font-by-name (we ship fonts in `compositions/fonts/` with `@font-face`, so a render
is identical on any machine); `media-treatment`, `remove-background`, `transcribe`, `tts`
(we have Whisper and Kokoro); shader transitions (`@hyperframes/shader-transitions` needs
their runtime); cloud/lambda/cloudrun; telemetry, `usage`, `events`, `feedback`, `memory`,
`share`, `templates pull`.

**On metering, precisely:** `hyperframes usage` in 0.10.x reads the *AI harness's*
subscription (Claude Code / Codex / Grok), not a HyperFrames plan. Local `hyperframes
render` is Apache-2.0 and free; the paid or account-gated parts are `cloud render`,
`share`, `templates pull` (Pro), `reverse` (Pro), HeyGen media, and the skills send
telemetry "usage notes" by default. So the coordinator's constraint holds for a slightly
different reason than metering: the CLI needs Node 22+, downloads a pinned Chrome, runs a
4,500-line orchestrator with BeginFrame probing and parallel workers, and its skills steer
every session toward an account. We adopt the contract and own a renderer that is ~300
lines. The upstream CLI remains usable as an **offline cross-check** (render the same
composition both ways and `ffprobe` both) — a tool, never a dependency.

**Ideas taken from their craft files** (`motion.md`, `captions.md`, `spec.md`,
`review.md`, `story.md`), which become the `agents/direction/references/` pack and the
compose defaults:

- Ease by role: arrivals `expo.out`/`power4.out`, camera moves `power2.inOut`, exits
  `power3.in`; exits 40–50% shorter than entrances; stagger words 60–120 ms.
- A landed title is dead still; vary entrances within a film; holds 0.5 s + 0.3 s a word,
  last line ≥ 2 s; title size 4–9% of frame height.
- Transitions with a cause; at most a third of seams hard cuts; the dip cut.
- Caption groups 3–5 words, one visible at a time, hard kill at group end, 80–120 px
  from the bottom landscape, bottom edge ≥ 672 px from the bottom portrait; fade the group
  or the words, never both.
- The BANNED list ("a dark void with small elements floating", "every element fading and
  sliding up", "the logo docked in a corner") — as `references/banned.md`.
- `SPEC.md`'s "every adjective as a number" — this is what `Direction` is: numbers, not
  adjectives.
- Motion assertions (`appearsBy`, `before`, `staysInFrame`, `keepsMoving`) — as our golden
  test vocabulary, not as a sidecar file.

**Declined ideas:** `STORYBOARD.md` as a plan layer (our beats + Direction are that, and
typed); storyline options before building (an interactive loop; we have one text box and a
render); music beds by default (no music stage exists; `film_silent` is their convention
not ours); `data-composition-variables` as a re-branding surface (the Timeline is the
single source).

### 2.2 OpenMotion: how it renders, and what is worth taking

**Render path, read from the code:** `src/workers/render-export.ts` hydrates a frozen
project snapshot into `/tmp/om-render-<jobId>`, injects Studio parity scripts, and spawns
**`hyperframes@0.9.7 render`** (the pinned npm CLI) with a strictly allowlisted
environment (`src/workers/render-env.ts`: `HYPERFRAMES_NO_TELEMETRY=1`, no secrets),
under a Chrome for Testing 156 and ffmpeg 9 pinned in `scripts/runtime-lock.json`; the
MP4 is verified with ffprobe (`scripts/verify-export.ts`: dimensions, fps, duration,
decode, audio). Filmstrips and thumbnails use `puppeteer-core` screenshots directly
(`src/workers/filmstrip-renderer.ts`). **It is headless Chrome + ffmpeg, local, and the
local render path has no paid dependency.** What is paid or cloud is the media generation
(BYOK model gateway) and the hosted MCP/Studio. Their README says it: "charges no software
subscription or per-render fee for this local workflow."

Worth taking: the env allowlist idea (a render subprocess that cannot see secrets — we
have none, but the principle of a clean env for Chromium is cheap); the ffprobe
verification shape (we already do `ffprobe` on the ffmpeg path; the browser provider
does the same); "readable multi-line source" for compositions so edits are targeted;
`Motion.md`'s timing-table shape as the human-readable form of a `Direction` (we can
print one from the IR; we do not parse one). The `animate`, `gsap-timeline`, `ui-animation`,
`review-animations` and `motion-design` skills are UI-motion craft (Emil Kowalski's
rules, GSAP's official timeline guide); the parts that transfer to film — ease tables,
"nothing appears from `scale(0)`", asymmetric enter/exit, "delete the animation" as the
first remedy — go into `references/motion.md`. There is no sprite-animation skill in that
checkout; `frame-*` skills are single-frame HTML looks (glitch title, light-leak chapter
card) written as Chinese spec prose — their *look recipes* (grain, light leak, letterbox)
are good element presets for chapter cards.

Declined: their MCP tool surface and project/version service (we have the manifest and
edit DAG); the template catalog (300 brand films we cannot ship); the Studio fork.

### 2.3 `src/shared/composition.ts` against the real contract

It was written to the contract from memory and nothing has ever rendered it. Reading it
against `format.md`:

| What it does | What the contract says | Effect if rendered |
|---|---|---|
| loads GSAP from `cdn.jsdelivr.net` | no network; everything local | offline render hangs on a blank page; non-deterministic online |
| gives cues `class="cue"`, not `class="clip"` | every timed element is `.clip` | the runtime does not time them: **all 117 cues render at once, stacked at the bottom** |
| one timed DOM element per word (117 for the demo) | one captions host with group timelines; `timeline_track_too_dense` warns above 3 timed elements per file | unworkable editor view; our renderer would cope, but the IR should carry groups |
| inline `style="transform: …"` on the `<img>` **and** GSAP tweens `transform` on it | no CSS transform on an element GSAP transforms; set start in `fromTo` | `gsap_css_transform_conflict`; GSAP's cached matrix and the CSS disagree on seek-back |
| tweens the raw `transform` string | tween `scale`/`x`/`y` on a wrapper inside the clip | works in GSAP but defeats its transform cache; the wrapper rule is what makes transitions composable |
| `transformFor()` emits `translate(-x%,-y%) scale(1/w)` | — | **the maths is off by the scale factor**: with `translate` left of `scale` the translation applies in post-scale space, so a pan lands short by factor `w` (8% instead of 9.5% for the zoomIn preset). Correct order is `scale(s) translate(-x%,-y%)`, or `x/y` in px after scaling. Verify in the slice-1 golden frame |
| no `<audio>` elements | narration is `<audio id data-start>` | silent under their renderer; under ours audio is mixed by ffmpeg, so this is a documented choice, not a bug — but say so |
| `font: system-ui` | bundled or `@font-face` to a file | different glyphs per machine |
| only `segments[0]`, throws otherwise | — | fine for v1 (compose emits one segment); v2 keeps one |
| asset URLs `${assetBase}/${path}` | `assets/...` relative, no leading slash | fine for our `page.route`; breaks if someone opens the file in Studio |
| no `data-fps` on the root | optional; renderer default 30 | our renderer reads fps from the Timeline, not the DOM |

`unsupported()` is correct and is the backbone of §3. The file is replaced in slice 1 by
`src/shared/composition/` (builder split per element kind, each under 200 lines); the
existing `toComposition()` signature stays for the test that pins v1 parity.

---

## 3. Timeline IR v2

### 3.1 Shape, in Zod

`src/core/timeline.ts` stays the owner of `Timeline` (the version union, `parseTimeline`,
`upgrade`). Element and track shapes live in `src/core/timeline-elements.ts`; the v1→v2
upgrade in `src/core/timeline-upgrade.ts`. All claimed in SCHEMAS.md under the IR table.

```ts
// timeline-elements.ts
const ms = z.number().int().nonnegative();
const unit = z.number().min(0).max(1);

/** Placement on the canvas, normalised. Full frame is {0,0,1,1}. */
export const Frame = z.strictObject({ x: unit, y: unit, w: z.number().gt(0).max(1), h: z.number().gt(0).max(1) })
  .refine((r) => r.x + r.w <= 1 && r.y + r.h <= 1, "frame extends past the canvas");

export const Ease = z.enum(["none", "power2.out", "power4.out", "expo.out", "power2.inOut", "power3.in", "back.out"]);

/** One property moving over a window, relative to the ELEMENT's own start. */
export const Tween = z.strictObject({
  property: z.enum(["scale", "x", "y", "opacity", "blur", "rotate"]),
  from: z.number(), to: z.number(),
  startMs: ms, durationMs: z.number().int().positive(),
  ease: Ease.default("none"),
});

const base = {
  id: z.string().min(1),
  /** Relative to the SHOT's start; an element outlives its shot only via transitionIn (§3.3). */
  startMs: ms, durationMs: z.number().int().positive(),
  z: z.number().int().min(0).max(99),
  frame: Frame,
  motion: z.array(Tween).max(8).default([]),
};

export const ImageElement = z.strictObject({ ...base, kind: z.literal("image"), assetId: z.string().min(1),
  fit: z.enum(["cover", "contain", "blur"]).default("cover"),
  /** Ken Burns, kept as a rect pair: the one motion ffmpeg can also render. */
  kenBurns: z.strictObject({ from: KenBurnsRect, to: KenBurnsRect }).optional() });

export const TextElement = z.strictObject({ ...base, kind: z.literal("text"),
  text: z.string().min(1).max(200), role: z.enum(["title", "subtitle", "lowerThird", "label"]),
  style: z.string().min(1),                                   // a name in compositions/styles/*.css
  entrance: z.enum(["none", "blurIn", "wordsBlurIn", "lettersUp", "fade"]).default("none"),
  exit: z.enum(["none", "blurOut", "fade"]).default("none") });

export const SolidElement = z.strictObject({ ...base, kind: z.literal("solid"), color: z.string().regex(/^#[0-9a-f]{6}$/iu), opacity: unit });

export const Element = z.discriminatedUnion("kind", [ImageElement, TextElement, SolidElement]);

/** The boundary INTO a shot. The previous shot's elements hold under it for durationMs. */
export const Transition = z.strictObject({
  kind: z.enum(["cut", "crossfade", "dip", "push", "blurSwap"]),
  durationMs: z.number().int().min(80).max(1500),
});

/** Captions as ONE track with a style, not 117 elements: the IR records intent, the renderer makes DOM. */
export const CaptionTrack = z.strictObject({
  cues: z.array(CaptionCue),                                     // v1's word cues, unchanged
  style: z.enum(["plain", "karaoke", "pop", "blurIn"]).default("plain"),
  groupWords: z.number().int().min(1).max(8).default(4),
  placement: z.enum(["bottom", "lowerThird", "center"]).default("bottom"),
});

export const ShotV2 = z.strictObject({
  id: z.string().min(1), startMs: ms, durationMs: z.number().int().positive(),
  elements: z.array(Element).min(1).max(12),
  transitionIn: Transition.default({ kind: "cut", durationMs: 80 }),
}).superRefine(/* element ids unique; every element window inside the shot; z unique per shot */);

export const AudioTrackV2 = AudioTrack.extend({
  /** THE product gap: without this a video can only get shorter by losing a whole shot. */
  inMs: ms.default(0),
  outMs: ms.optional(),                                         // absent = the asset's end, as v1
  fadeInMs: ms.default(0), fadeOutMs: ms.default(0),
});

export const SegmentV2 = z.strictObject({
  id: z.string().min(1), kind: z.enum(["intro", "body", "outro"]),
  startMs: ms, durationMs: z.number().int().positive(),
  shots: z.array(ShotV2), captions: CaptionTrack,
}).superRefine(/* shots abut, never overlap (unchanged invariant); transitionIn.durationMs <= previous shot's durationMs / 2 */);

// timeline.ts
export const TimelineV1 = /* today's schema, unchanged, version: z.literal(1) */;
export const TimelineV2 = z.strictObject({ version: z.literal(2), canvas: Canvas, assets: /* same */,
  segments: z.array(SegmentV2), audio: z.array(AudioTrackV2),
  /** What the person asked for and the direction agent decided; recorded, never interpreted by renderers. */
  direction: DirectionSummary.optional() }).superRefine(/* asset references resolve, as v1 */);
export const Timeline = z.discriminatedUnion("version", [TimelineV1, TimelineV2]);

/** The renderer capabilities a timeline needs. Computed, never stored. */
export function requirements(t: Timeline): ReadonlySet<"elements" | "transitions" | "captionMotion" | "audioTrim">;
export function upgrade(t: Timeline): z.infer<typeof TimelineV2>;   // v1 -> v2 is total and pure
```

### 3.2 What a v1 Shot becomes

A v1 `Shot { assetId, from, to }` upgrades to a `ShotV2` with one `ImageElement` at
`frame {0,0,1,1}`, `z: 0`, `kenBurns: {from, to}`, `transitionIn: cut`. A v1 `captions`
array becomes `CaptionTrack { cues, style: "plain" }`. A v1 `AudioTrack` gains
`inMs: 0`, no `outMs`. `requirements(upgrade(v1))` is the empty set — which is the
compatibility proof: **a v1 timeline needs nothing the ffmpeg renderer lacks.**

### 3.3 How a transition is expressed without breaking the abutting invariant

Shots still abut and never overlap; the cursor that keeps narration and cues aligned is
untouched. `transitionIn` on shot *n* instructs the renderer to keep shot *n−1*'s
elements visible under shot *n* for `durationMs` after shot *n* starts, and to run the
named blend over that window. The audio cursor does not move; shot *n*'s narration starts
at shot *n*'s `startMs` as before. The refinement `transitionIn.durationMs <= prev.durationMs/2`
stops a transition eating a short shot.

### 3.4 Captions become a track; the audio out-point

Captions were "a flat array on the segment with absolute times" (`unsupported()`); they
stay cues (the data Whisper produced, which `edit-parse` and `ass.ts` read), and gain a
style, grouping and placement on one track. The renderer builds one `.clip` per group with
its own small timeline (pop/blur-in per word on the cue timings, hard kill at group end).
`ass.ts` keeps reading `cues` for the ffmpeg path.

`AudioTrackV2.outMs` is the honest answer to "it's too long". With it, `retime` below the
narration floor becomes legal **as an explicit trim** — a new op `trim` (`{ op: "trim",
shot, seconds }`) that sets the shot's duration and the narration's `outMs` together, with
`checkOp` refusing a trim that would cut inside a word (the Whisper timings say where words
end; the rule goes in `REFUSALS` and therefore into the editor's generated rules file).
`retime` keeps today's floor semantics so no existing node changes meaning.

### 3.5 Compatibility: old runs still render

- Every persisted compose artifact is v1 and parses as `TimelineV1` unchanged; the
  discriminated union is on `version`, so **no field of v1 moves**.
- `compose` emits **v1 when the run is not animated** (`direction.motion === "still"`,
  the default). Its unit input is unchanged for such runs, so `inputHash` is unchanged,
  so every existing compose and render artifact is still a cache hit. This is the test
  in slice 2: the demo fixture's compose artifactId before and after the IR change.
- `ffmpeg/kenburns` accepts `Timeline` (the union), calls `upgrade()`, and renders when
  `requirements()` ⊆ `{}`; otherwise yields `ok: false` with
  `"this timeline needs transitions; route render to browser/hyperframes or hybrid/by-need"`.
  Honest refusal, chain falls through, no silent flattening.
- `mock/render` accepts both and records `version` and `requirements` in its summary.
- `test/core/timeline.test.ts` keeps every v1 case; `timeline-upgrade.test.ts` pins that
  `upgrade(v1)` of the demo expected shape has 8 shots × 1 element, 117 cues, zero
  requirements.

---

## 4. The browser renderer: `browser/hyperframes`

### 4.1 Shape

From `bun run gen:provider --stage render --id browser/hyperframes` (backend `browser`
already exists in the `Backend` enum). `meta: { ramGB: 1.5, heavy: false, version: "1.0.0" }`.
Params: `{ crf: 18, preset: "medium", frameFormat: "png" | "jpeg", scale: 1 }`.

```
run(units):
  for each unit:
    t = upgrade(parseTimeline(unit.input.timeline))
    html = buildComposition(t, { assetBase: "avs-asset://" })        # pure, src/shared/composition/*
    write workDir/<unit>/index.html (+ vendor gsap, styles, fonts copied by path)
    browser = chromium.launch({ headless, executablePath from ms-playwright cache, args: software GL })
    page.route("avs-asset://**", serve from artifactsDir)             # no server, no file:// flags
    page.setViewportSize(canvas); goto(index.html); await fonts.ready; await __timelines.main
    ffmpeg = spawnStdin(["-f","image2pipe","-framerate",fps,"-i","-", ...audio inputs (+ atrim/afade from AudioTrackV2), "-c:v","libx264","-pix_fmt","yuv420p", out])
    for frame in 0..frames-1:
      await page.evaluate(t => { window.__timelines.main.time(t, true) }, frame/fps)   # paused timeline, suppressEvents
      await page.evaluate(() => window.__hfWaitForSeekCompletion?.())                  # canvas/WebGL elements, if any
      png = await page.screenshot({ type, clip: canvas, animations: "disabled", caret: "hide" })
      ffmpeg.stdin.write(png)
    close stdin; await ffmpeg; ffprobe the file; yield { videoPath, durationMs, bytes }
```

Only `core/sidecar.ts` may spawn: it gains `spawnStdinPipe()` (a sibling of `runOrThrow`,
~40 lines) and Playwright's browser process is registered with `core/children.ts` so a
SIGTERM kills it. `isAvailable()` checks the Chromium headless shell exists in the
Playwright cache and ffmpeg resolves; the reason names the fix (`bunx playwright install
chromium-headless-shell`). `playwright-core` is added to the root `package.json` pinned to
the version `ui/` already has (1.65.2; its cached builds are on this machine).

**Which browser:** Playwright's `chromium_headless_shell` — already cached (builds 1208–1248
in `~/Library/Caches/ms-playwright`), the lightest Chromium, deterministic software
rasterisation. Not full Chrome for Testing (OpenMotion's pick, for GPU canvas parity we do
not need in slice 1); not Puppeteer (a second automation dependency when one is already a
devDependency). Playwright's `page.screenshot` uses CDP `Page.captureScreenshot`; HyperFrames'
`HeadlessExperimental.beginFrame` path is faster but is the thing their 4,500-line
orchestrator exists to make reliable. We start with screenshots, measure, and keep
BeginFrame as the known upgrade behind the same provider.

**Why frames piped, not a recorded video:** recording follows wall-clock time and drops
frames under load; seek-and-screenshot is a pure function of `frame/fps`, which is the
whole reason to adopt the contract.

### 4.2 Cost and the budget

Headless shell + one page at 1080p: ~400–800 MB, declared `1.5 GB` to be honest about
PNG buffers. `heavy: false`, so it needs no lease of the heavy queue — and it never
coexists with FLUX because `render` is downstream of `image` and the image provider's
`unload()` has run. Chromium is CPU-bound on software GL: no Metal contention with MLX,
but a fanless M4 throttles on a 27,000-frame render; one page, one worker, and the
`stage:note` reports frames/s every 300 frames so a stall is distinguishable from a hang.
Estimated 1–2 s/s at 1080p30 (a 15-minute video ≈ 15–30 min, the same order as its images);
~0.4 s/s at the demo's 960×540. **Slice 1 records the real number.**

### 4.3 The compositions directory

`compositions/` (exists, empty) holds **static** things the builder references, never a
generated page: `vendor/gsap.min.js` (3.14, Apache-2.0 compatible "no charge" licence for
the core), `base.css` (the `.clip`, `#root`, caption host rules), `styles/*.css` (named
text styles the `TextElement.style` enum points at), `fonts/*.woff2` + `fonts.css`, and
`captions/<style>.js` (the per-group timeline builders for `pop`, `blurIn`, `karaoke`).
A registry block dropped into `compositions/blocks/<name>.html` is mountable by a future
`BlockElement` (not in v2; build-two-then-generalise). `compositions:check` lints every
file here against §2.1's adopted rules (no network, paused timeline registered last, no
CSS transform on tweened elements).

### 4.4 Testing without a GPU

- **Pure, no browser:** `src/shared/composition/*` builders — golden HTML for the demo
  timeline; every adopted contract rule asserted on the output (`.clip` on every timed
  element, no `http`, timeline registered after tweens, caption groups ≤ `groupWords`,
  `scale(...) translate(...)` order in the Ken Burns wrapper).
- **Browser, skipped when absent** (the pattern `ffmpeg` tests already use): a 1-second,
  30-frame composition with a square tweened `x: 0 → 100%` and a caption group; seek to
  frame 15 and decode the PNG with `src/shared/png.ts`; assert the square's left edge at
  50% ± 1 px and the caption group visible; seek frame 15 twice and assert identical
  bytes (determinism); seek backwards to frame 3 and assert it matches the forward
  capture of frame 3 (the `fromTo` rule).
- **Parity:** render the demo v1 timeline with both providers; `ffprobe` duration, fps and
  frame count equal; mean absolute pixel difference of frame 0 under a threshold (the
  only thing that should differ is caption rendering and anti-aliasing).
- **Motion assertions** (from `*.motion.json`, as test helpers): `appearsBy(sel, s)`,
  `before(a, b)`, `staysInFrame(sel)`, `keepsMoving(win)` implemented over the same
  seek-and-screenshot loop, used by the slice-2 and slice-4 golden tests.
- **E2E:** `--profile fast-animated` (mock models, real browser) is the second entry in
  `test/e2e/`, skipped without Chromium, run locally before claiming done.

### 4.5 A policy renderer: `hybrid/by-need`

Two real renderers now exist, so a policy provider is justified (ADR 0011) and is exactly
the shape ADR 0005 names: `hybrid/by-need` (`gen:provider --stage render`) reads
`requirements(timeline)`, dispatches the unit to `ffmpeg/kenburns` when the set is empty
and to `browser/hyperframes` otherwise, by id through `ctx.providersFor("render")`, passing
`ctx.paramsFor(id)` (the lesson `hybrid/photo-or-generate` learnt). Profiles route
`render: [hybrid/by-need]`; `hybrid/by-need`'s params name both ids so a profile can swap
either. Stills keep rendering through ffmpeg at today's speed; nothing about a still run
changes.

---

## 5. How the chat decides, and where "animated" lives in the pipeline

### 5.1 The decision is a typed `Direction`, carried by the run

Four places were considered. A **format** (`formats/animated.yaml`) is wrong: a format is a
canvas and container, and "animated" is orthogonal to 9:16. A **profile** is half right —
it chooses the renderer — but the person's words must decide, and a profile is chosen by
the server, not typed. A **field on the Timeline** is where it ends up, but the Timeline
is compose's output; the decision must enter compose's *input* to reach the hash. So:

```ts
// src/core/direction.ts (claimed: Direction, DirectionSummary, Motion*)
export const Direction = z.strictObject({
  motion: z.enum(["still", "animated"]),
  /** Numbers, not adjectives — SPEC.md's rule, typed. All defaulted so a Direction with only `motion` is complete. */
  transitions: z.strictObject({ kind: Transition.shape.kind, durationMs: z.number().int().min(80).max(1500), everyNthCutIsHard: z.number().int().min(1).default(3) }).default(…),
  captions: CaptionTrack.omit({ cues: true }).default(…),
  titles: z.strictObject({ chapterCards: z.boolean(), entrance: TextElement.shape.entrance, holdMs: ms }).default(…),
  kenBurns: z.strictObject({ zoom: z.number().min(0.01).max(0.5) }).default({ zoom: 0.12 }),
  look: z.strictObject({ ground: z.string(), ink: z.string(), accent: z.string(), display: z.string() }).default(…),
});
export const DirectionSummary = Direction.pick({ motion: true, transitions: true, titles: true });
```

- `runs` gains a `direction` column (JSON, default `{"motion":"still"}`), recorded with
  the request (ADR 0010) so `avs redo` replays it.
- `RunContext.request.direction` is added beside `edits`, for the same reason `edits` is
  there: a pure stage has no params, and compose must hash it.
- `compose.plan()` puts `direction` in its unit input. **A still run's input is
  byte-identical to today's** because `Direction` with `motion: "still"` is *omitted* from
  the input (`...(direction.motion === "still" ? {} : { direction })`), so every existing
  compose artifact stays fresh. That one line is the compatibility guarantee, and it has a
  test.
- `buildTimeline()` emits v1 for still, v2 for animated. The animated fold adds: a
  transition on every shot but the first (every `everyNthCutIsHard`-th stays a cut, the
  dip cut before it), the caption track style, chapter title cards from the script
  outline's section headings (an `intro`-kind segment per section is **not** added — one
  `TextElement` with `role: "title"` over the first shot of each section, entrance from
  `titles.entrance`, dead still after landing, exit before the shot ends), and Ken Burns
  on a wrapper element. `build.ts` is 129 lines; the v2 fold goes in
  `compose/build-animated.ts` with the shared cursor logic extracted to
  `compose/cursor.ts` first (test-first: the extraction must not change the demo
  Timeline).

### 5.2 Who writes the Direction

Defaults are deterministic and complete: a `Direction` with only `motion` set is a full,
good-looking spec (the craft numbers from §2.1 baked into the defaults). The
**`direction` agent** (`agents/direction/`, plan 01 §3.2) refines it when a model is
available and not busy: input `{ topic, language, canvas, sources excerpt, words the
person used }`, output `withEscape(Direction.partial())` — a partial the defaults fill —
with `check` enforcing that colours are hex, that `titles.holdMs ≥ 500 + 300 × words`
(the hold rule, generated into its rules file), and the BANNED list as prose in
`references/banned.md`. It runs at generate time inside the chat door (the latency hides
behind a render that takes minutes), has `run.request` so it is the thing that calls
`spawnRun` with the Direction attached, and when it refuses or is unavailable the
defaults ship. It is **not** on the still path at all. Its eval corpus: twenty topics
with phrasings, judged on "every number inside its range" and "no banned default
chosen" — mechanical judges, which is why this agent is safe to ship early.

### 5.3 Vocabulary, defaults, and the edit verb

Deterministic, in `src/shared/intent.ts` and `src/shared/edit-parse.ts`; a line each in
`test/shared/intent.test.ts`:

```
ANIMATED  = /\b(?:animated|animation|animate|motion\s+graphics|kinetic|moving)\b/iu
DRAWN     = /\b(?:cartoon|anime|drawn|hand-?drawn|claymation|3d)\b/iu
```

| You type | Intent |
|---|---|
| `make an animated video about X`, `make a video with animation about X`, `/run --animated X` | `generate` with `direction.motion: "animated"`; the GENERATE pattern gains an optional `(?:animated\|motion\s+graphics\|moving)?` before the noun and a trailing `with animation` clause; topic is still only what follows `about` |
| `make a video about X` | `generate`, `still` — **the default when nothing is said**, because it is today's behaviour and cache-stable |
| `make a cartoon about X` | `refused`: "I make animated motion graphics over generated stills, not drawn animation; say 'animated' for that" — honest, not a guess |
| `make it animated`, `animate it`, `add motion`, `make it move` (with a run) | `edit` → `{ op: "style", motion: "animated" }` |
| `make it still`, `no animation`, `plain version` (with a run) | `edit` → `{ op: "style", motion: "still" }` |
| `use crossfades`, `faster cuts`, `bigger titles` | `unknown` → clarifier (plan 01); later an editor op once `Direction` fields are editable |

The **`style` op** is video-level, the first op without a shot: `EditOp` gains
`z.strictObject({ op: z.literal("style"), motion: z.enum(["still","animated"]) })`;
`Edits` gains `video: z.strictObject({ motion: … }).optional()`; `foldLog` keeps the last
`style`; `buildTimeline` reads `edits.video.motion ?? request.direction.motion`;
`checkOp` accepts it when a run exists; `describeOp` says "Animated version" / "Still
version"; `parseInstruction` handles it before the shot-number guard. In the DAG it is a
node like any other: "make it animated" → render → "undo" → the still render is a cache
hit. Re-rendering through `submitEdit` replays the original profile; because every profile
routes `render: [hybrid/by-need]`, the browser renderer is reachable without a profile
change, which is what makes the edit verb honest.

### 5.4 What it costs, and caching consequences

Switching an existing video to animated recomputes compose and render only (the
Direction is in compose's input, and `style` is in `edits`); script, beats, TTS, STT and
images are reused. Switching back is a cache hit. A still run never touches the browser.
Changing `agents/direction/` invalidates only animated runs' compose+render (its pack
hash reaches compose's input through the Direction it wrote, which is recorded on the
run — the Direction *value* is what is hashed, so an unchanged value from a changed pack
is correctly still fresh).

---

## 6. Slices (track B). Each ends green and shows something.

| # | Slice | First failing test | Visible | Size |
|---|---|---|---|---|
| B1 | **`browser/hyperframes` on v1.** `src/shared/composition/` builders (replacing `composition.ts`, fixing §2.3), `compositions/` statics, `playwright-core` root dep, `spawnStdinPipe` in `core/sidecar.ts`, the provider via `gen:provider`, `compositions:check`, caption groups with `pop` on the Whisper timings, `profiles/fast-animated.yaml` (mock models, browser render). | `test/shared/composition.test.ts`: "every timed element is a `.clip`; no `http` anywhere; the timeline is registered after the last tween; the Ken Burns wrapper's transform is `scale() translate()`"; `test/providers/render-browser.test.ts` (skips without Chromium): "frame 15 of a 1 s pan has the square at 50% ± 1 px; frame 15 twice is byte-identical; frame 3 after seeking back equals frame 3 forward" | `avs run fixtures/demo --profile fast-animated` plays, with captions that pop in word by word — not possible with ffmpeg+ASS; `docs/experiments.md` gets the s/s row | 2 days, one sitting for the first frame |
| B2 | **IR v2 + transitions.** `timeline-elements.ts`, `timeline-upgrade.ts`, the union; `requirements()`; ffmpeg's honest refusal; `mock/render` records version; `hybrid/by-need`; `compose/cursor.ts` extraction; `build-animated.ts` with crossfade/dip; `Direction` + `runs.direction` + `request.direction`; browser renders v2. | `test/core/timeline-upgrade.test.ts`: "`upgrade(demo v1)` has zero requirements"; `test/stages/compose-compat.test.ts`: **"the demo's compose `inputHash` and artifactId are unchanged when direction is still"**; `test/providers/render-ffmpeg.test.ts`: "a timeline with a crossfade yields ok:false naming browser/hyperframes"; browser golden: "at a crossfade's midpoint both images are visible at ~50% opacity" | `avs run fixtures/demo --profile fast-animated --direction animated` plays with crossfades and a dip before every third cut; a still run is byte-identical to before | 2 days |
| B3 | **The chat decides.** `ANIMATED`/`DRAWN` patterns, the GENERATE extension, the `style` op end to end (`edits.ts`, `edit-parse.ts`, `edit-check.ts`, `describe-op.ts`, `build`), `spawnRun` carries `direction`, `submitEdit` replays it, the composer's card says "animated" | `test/shared/intent.test.ts` corpus rows for every line of §5.3's table (the hit-rate test must stay ≥ 0.8 and the vague set must stay unknown); `test/core/edits.test.ts`: "a `style` op folds to `video.motion` and undo restores it"; `test/api/chat-reply.test.ts`: "`make a cartoon about X` is refused with the hint" | typing "make it animated" then "render it" produces the animated video; "undo" then "render it" is a cache hit | 1 day |
| B4 | **Titles and the direction agent.** `TextElement` chapter cards from the outline headings; `compositions/styles/*.css`; `agents/direction/` with its corpus (plan 01 A6); defaults from §2.1 craft numbers | browser golden with motion assertions: "the chapter title `appearsBy` 0.5 s, is dead still from 0.9 s until its exit, exits before the shot ends"; `test/agents/direction.test.ts`: "a partial from the agent is filled by defaults and never breaks a range" | the first shot of each section opens on an animated chapter title; `bun run eval direction` prints its number | 2 days |
| B5 | **Audio out-point and `trim`.** `AudioTrackV2.outMs`, ffmpeg `atrim`/`afade`, the browser path's ffmpeg args, the `trim` op with its word-boundary refusal in `REFUSALS` (so the editor agent's rules file learns it) | `test/core/edits.test.ts`: "trim below the floor is legal; trim inside a word is refused with `inside-a-word`"; render golden: "a trimmed shot's narration ends at outMs ± 1 frame" | "shot 4 trim to 3 seconds" works; "it's too long" has an answer other than cutting scenes | 1 day |
| B6 | **2.5D parallax, after an experiment.** Spike first (½ day): depth-anything-small on 5 demo stills, a WebGL displacement element, eyeball the edges. Build only if the spike is convincing: a `depth` stage (`gen:stage --upstream image`), `ImageElement.depthAssetId`, the shader element | spike row in `experiments.md` before any repo code; then "a depth artifact is planned per image unit and reused on redo" | shots breathe in depth as the camera moves | 3 days if kept |

Names to claim in SCHEMAS.md (`reserved` at B1/B2): `CompositionParts`/`BuildOptions`
(`src/shared/composition/`), `Frame`, `Ease`, `Tween`, `ImageElement`/`TextElement`/
`SolidElement`/`Element`, `Transition`, `CaptionTrack`, `ShotV2`, `AudioTrackV2`,
`SegmentV2`, `TimelineV1`/`TimelineV2`, `Direction`/`DirectionSummary`, `StdinPipe`
(`core/sidecar.ts`), `depth` stage IO (B6).

Generators used: `gen:provider` ×2 (`browser/hyperframes`, `hybrid/by-need`),
`gen:provider` for `agent/direction` (plan 01), `gen:stage` for `depth` (B6 only). New
gate: `compositions:check`. Provider version bumps: `ffmpeg/kenburns` → 1.3.0 when it
learns `upgrade()`/refusal (its output for v1 is unchanged, but its logic is not — the
rule is the rule); `mock/render` → 1.1.0.

---

## 7. ADR drafts

### ADR 0017 — Timeline IR v2: elements, transitions, a caption track, an audio out-point

```
# 0017 Timeline IR v2 — extends 0005
Status: accepted (extends 0005; 0005 remains the seam rule)

Decision: Timeline becomes a discriminated union on `version`. v1 is unchanged and
remains what compose emits for a still run. v2 replaces a Shot's single assetId with an
ordered list of Elements (image, text, solid) each with a frame, a z-order and property
tweens; expresses a transition as `transitionIn` on the shot it enters, with shots still
abutting; makes captions one CaptionTrack (the v1 cues plus style, grouping, placement)
rather than elements; and gives AudioTrack an in/out point and edge fades. A pure
`upgrade(v1)` yields a v2 with zero `requirements()`. Renderers accept the union, call
`upgrade`, and refuse with a named reason any requirement they lack; a policy renderer
(`hybrid/by-need`) dispatches by requirements.

Why: `unsupported()` in composition.ts enumerated the four gaps from an attempted real
translation — layers, transitions, captions-as-things, per-element motion — and
animation needs all four. The abutting invariant and the compose cursor are what keep
narration and cues aligned, so transitions are expressed on the boundary, not as overlap.
Captions as 117 elements would make the IR a DOM; a track records intent. The audio
out-point closes a product gap: without it a video can only be shortened by deleting a
whole shot.

Consequence: compose's unit input is unchanged for still runs (direction is omitted when
still), so every existing artifact stays fresh — that is a test, not a hope. ffmpeg/
kenburns' version bumps because its logic changed even where its output did not. New
shapes live in core/timeline-elements.ts and core/timeline-upgrade.ts; timeline.ts stays
the owner of Timeline. `trim` joins the edit vocabulary; `retime` keeps its floor.
```

### ADR 0018 — Own the renderer, adopt the HyperFrames contract

```
# 0018 A browser renderer we drive ourselves, under the HyperFrames composition contract — extends 0012
Status: accepted (extends 0012)

Decision: `browser/hyperframes` renders the Timeline by building a composition that obeys
the HyperFrames contract (clips with data-start/data-duration, one paused GSAP timeline
registered at window.__timelines[id], deterministic: no clock, no unseeded random, no
network, no infinite repeats; z-index for paint order), opening it in Playwright's
Chromium headless shell, seeking the paused timeline to frame/fps, screenshotting, and
piping frames to ffmpeg with the audio tracks. The HyperFrames CLI, Studio, registry
installer and account features are not dependencies. GSAP and fonts are vendored in
compositions/. A second real renderer makes the policy renderer `hybrid/by-need`
legitimate under ADR 0011.

Why: 0012 chose HyperFrames over Remotion for its licence and its plain-HTML format; the
format is the valuable part and it is what makes frame-by-frame rendering reproducible.
Their CLI needs Node 22+, a pinned Chrome download, a 4,500-line capture orchestrator and
a telemetry/account surface this repo's charter excludes; its local render is Apache-2.0
and free, so it remains usable as an offline cross-check. OpenMotion, which is also
Apache-2.0, renders locally through that same CLI plus Puppeteer and ffmpeg with no paid
dependency — confirming the stack, not requiring the dependency. Playwright is already a
devDependency and its headless shell is already cached on this machine.

Consequence: compositions/ holds statics only and is linted (`compositions:check`);
registry blocks remain mountable source. core/sidecar.ts gains a stdin-pipe spawn;
children.ts tracks the browser. The renderer is light (1.5 GB), never resident beside
FLUX, single-worker, and reports frames/s. The seam test of 0005 is finally run for real:
if this provider needed a change in core/ or pipeline/ beyond the IR itself, the seam
leaked, and this ADR says so.
```

### ADR 0019 — Animation is programmatic motion over stills; the person's words decide

```
# 0019 Animation is programmatic motion over stills, chosen by the request — extends 0014
Status: accepted (extends 0014; 0014's prohibition on local generative video stands)

Decision: "Animated" means layered elements, transitions, animated captions and kinetic
titles over generated stills, rendered by the browser renderer. It is requested by the
person's words ("animated", "animation", "motion graphics", "kinetic", "moving") at
generation or as the video-level edit `style`; the default when nothing is said is still.
The decision is a typed `Direction` recorded on the run, carried in `request.direction`,
hashed into compose's input, and refined — never invented — by the `direction` agent,
whose defaults are complete and whose absence changes nothing. "Cartoon", "anime",
"drawn" are refused with a hint, not approximated.

Why: 0014 is a memory argument about generating video and it is untouched. Everything
here is CPU/GPU-cheap, deterministic and local. Putting the decision in a format or a
profile would let the server, not the person, decide; putting it only on the Timeline
would keep it out of the hash. A Direction of numbers rather than adjectives is what
stops every animated video looking generated (the reference repos' own finding).

Consequence: runs gains `direction`; RunContext.request gains `direction`; compose emits
v1 for still and v2 for animated; all profiles route render through hybrid/by-need so
the edit verb is honest without a profile change; intent.ts gains two patterns and the
corpus gains their rows; the vague set must remain unknown. A still run is byte-identical
to today's, and that is tested.
```

---

## 8. What could go wrong, and the cheapest experiment that would tell us early

| Risk | Cheapest early test |
|---|---|
| seek-and-screenshot is slower than estimated (>3 s/s at 1080p) | **first hour of B1**: a 10-second, two-shot composition at 1080p30 through the loop; record s/s. If > 3, switch `frameFormat` to `jpeg` (q=95) and `scale` the capture; BeginFrame is the next step behind the same provider |
| a seek is not deterministic (a frame differs between two captures) | the "frame 15 twice" and "seek back to 3" tests in B1; the usual causes are a CSS `transition`, a `from()` tween, or fonts not ready — all covered by `compositions:check` and `fonts.ready` |
| Chromium memory beside the pipeline | `footprint -p` on the headless shell during the B1 demo; declared `ramGB` is set from the measurement, as FLUX's was |
| the ffmpeg zoompan and the CSS Ken Burns disagree (the transform-order bug) | the parity test: frame 0 and the last frame of a zoomIn shot, mean absolute difference under 4/255 after both paths; if it fails, the CSS order is the first suspect |
| the IR change invalidates existing runs | `compose-compat.test.ts` on the demo, and a one-off check of the latest real run's compose artifactId before B2 merges |
| transitions make captions drift or overlap a cut | the B2 golden asserts the caption group of shot n−1 is killed by shot n's start even under a crossfade |
| chapter titles cover the subject's face in a supplied-photo run | `staysInFrame`/placement test with the `blur` fit; titles default to the lower third on `hybrid` profiles |
| the animated video looks "generated" (everything blurs in, all the same) | the direction eval's banned-default judge; the fold varies entrance per section from a seeded choice |
| `compose/build.ts` crosses 200 lines | the cursor extraction is step one of B2 and must not change the demo Timeline (test first) |
| "animated" in a topic ("a video about animated films") routes wrong | corpus row: `make a video about animated films` → still, topic "animated films" — the ANIMATED pattern applies only before the noun or in a trailing `with animation` clause |
| depth maps produce halos on faces (B6) | the spike on five stills, looked at by a person, before any repo code |
