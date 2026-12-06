# Plan 03 — Direction: the harness that makes quality measurable

*Plan only. Nothing here is built. Assumes `01-agents.md` (packs, the prompt manager, the
eval discipline; A0 and A1 are done) and `02-animation.md` (the browser renderer; B1 is
done, IR v2 is not). This plan does not replace either: it is the harness both of them
run inside. ADR numbers continue from 0019.*

**Written against:** commit `af26e51`; `src/core/timeline.ts` v1; `src/stages/compose/build.ts`;
`src/shared/composition.ts` + `composition/{motion,caption-lines,contract,transform}.ts`;
`src/providers/render/browser-hyperframes.ts` 1.2.0; `src/providers/beats/ollama-qwen-beats.ts`
1.1.0; `src/shared/kenburns.ts` (the pacing commit, `1808677`); `~/Desktop/hyperframes-reference`
(`skills/hyperframes/references/{spec,story,review,motion,look,captions,film,sound}.md`,
`packages/cli/src/utils/craftAudit.ts`, `registry/examples/{warm-grain,kinetic-type}`);
`~/Desktop/openmotion-reference/library/design/skills/{animate,review-animations}`.

---

## 0. The decision in one paragraph

The model is not the problem; the harness is. Three rounds of one experiment scored 30%,
15% and 85% on the same twenty sentences against the same 7B, and the only variable was
the instruction (`docs/experiments.md`). HyperFrames' films are good because their harness
is a **loop with measurement in it**: a spec of numbers, a `check` that measures craft, a
review that names every default on screen, a BANNED list that grows per film, and a
second render. Ours is **one pass with nothing measured**: the person watching is the only
detector. So this plan adds, in this order, (1) a **film check** — a pure function of the
Timeline and the composition HTML that turns "it does not look as good" into a numbered
list; (2) a **typed `Direction`** — the spec, numbers not adjectives, loaded from
`styles/*.yaml`, reaching the image prompts, the compose fold, the composition HTML and
`artifactId`; (3) a **bounded review loop** driven by code over `avs redo`, that changes
only what costs compose+render or one image, and shows a person what changed between
passes; (4) a **review stage** that looks at the generated frames — a cheap ffmpeg
luminance pass always, a 3 GB local vision model when the machine is free; (5) an **eval
beside everything that writes** — the shot-designer pack, the direction agent, the film
check itself. The first slice is the check, because it makes everything after it
measurable. And it is said plainly below which parts of the gap no harness closes,
because the reference films are motion graphics and ours are narrated stills.

---

## 1. What their harness has that ours does not

| Missing part | Theirs | Ours today | Evidence it matters here |
|---|---|---|---|
| **Measurement** | `check` warns on `line_unread`, `dead_stretch`, `text_below_floor`, `first_frame_empty`, `blank_span`, `film_silent`, with thresholds in `craftAudit.ts`; `snapshot --review` writes contact sheets | nothing scores any output — not a frame, a timing or a line | the slideshow was diagnosed by hand after three renders (`1808677`): a 12% push over 15 s is 8 px/s, under perception. A check would have said so at compose time, in milliseconds |
| **A spec** | `SPEC.md`: GOAL/OUTPUT/TIME/LOOK/OBJECTS/MOTION/SHOTS/BANNED/QA, a number wherever an adjective would be | one string: `"cinematic still, muted colour grade, shallow depth of field, natural light"`, plus constants scattered through `motion.ts`, `kenburns.ts`, `caption-lines.ts`, `composition.ts` | every number we have is a good one, and none of them is in one place, named, or reachable by a style file, an agent or the hash |
| **Iteration** | render → review → name the defaults → add to BANNED → fix → render; the list grows per film | render once. `avs redo <stage> --from-run` and content-addressed resume make a second pass cheap; nothing drives one | the four fixes of the last afternoon (blur swap, pacing, lines, grain) were each a manual pass with the user as the review |
| **Review of the images** | describe each beat frame as a stranger would; an object you would have to explain is P0 | fourteen FLUX images, none looked at by anything | `shot-designer` forbids faces and nothing checks whether FLUX obeyed; a beat's image can be about something else entirely and the film still renders |
| **An eval on what writes** | the review loop is the eval | plan 01's corpora exist for narrator/shot-designer in design, not on disk; the beats `style` string has never been compared to any alternative | the 30/15/85 result: the person writing the instruction was confidently wrong twice |

---

## 2. Honesty first: what closes, and what does not

The reference films are **motion-graphics launch films**: vector objects, product UI, kinetic
type carrying an argument, a camera travelling through worlds, cuts on a beat, match cuts,
objects that become the next shot, a person iterating with a review loop over hours. Ours
are **narrated documentary stills**: a 4B diffusion model that cannot draw a consistent
character, write legible text or produce a vector; a 7B writing the script in one pass; the
narration as the clock; shots as long as their sentences. No harness changes that genre.

**What a harness closes** (reachable by numbers, rules and a bounded loop, on this machine):

- the slideshow: perceptible moves, shots held to the sentence budget, a reveal inside a
  long shot timed to the spoken word (§3.4 below is the single biggest finding in the
  reference material for our genre);
- the generated look: no dark void, no glow, no floating particles, a grain and a vignette
  and a grade that reads as one film across fourteen images; a BANNED vocabulary the shot
  designer cannot use and a check that sees when FLUX used it anyway;
- captions that read as lines, never flash, never start at 0 s, with the last line held;
- a thumbnail frame, no blank span, no silent film — a **music bed under the voice is the
  cheapest large improvement available and needs no model** (§3.6);
- images that match their line, and no face where the direction said none;
- an answer to "what changed" between two renders, and a number that moves.

**What does not close with generated stills, whatever the harness:**

- *cause-and-effect story.* "Every shot moves the story; lines read as 'so…', 'which
  means…'" is a script property. The 7B's documentary prose is recorded as accurate-or-
  fluent, not reliably both (`experiments.md`). A harness can measure sentence length and
  grounding; it cannot make a one-pass 7B write a story arc. That needs a larger model, a
  human editor, or supplied notes written as a story.
- *objects that read.* "A mirror is silvered glass with a bright edge and a mount" is
  drawable in HTML; FLUX draws a photograph of a mirror or of something else. The vision
  pass can say which; it cannot fix a still that does not read, only ask for another one.
- *one hero move with secondary moves.* A still has no parts. Secondary motion needs IR v2
  elements (titles, labels) over the picture, or 2.5D parallax (B6, a spike). Until then
  "one hero move per shot" is exactly what we have, and the check should say "one move,
  nothing secondary" as information, not as a fault.
- *match cuts, object-to-object chains, worlds, cuts on the beat.* Not in this product.
  The right transition vocabulary for stills is the one `motion.md` lists for one stage:
  blur swap, dip cut, colour flood under a chapter title — three kinds, with a cause.
- *a human in the loop.* Their review is a person looking at contact sheets. Our loop
  (§5) is code with a fix table and, later, a 7B reviewer with a closed vocabulary. It will
  catch what has a number. It will not notice that a frame is dull.

**The right target, stated so the check can measure it:** *a well-made documentary short
of stills over narration — the museum-film / visual-essay genre — where every shot moves
perceptibly, something new appears every few seconds, the captions are read, the look is
one film, nothing is a void, and a bed plays under the voice.* HyperFrames' `types/` has
no file for this genre; `styles/documentary.yaml` (§4.3) is ours, and the direction pack's
`references/documentary.md` is its prose.

---

## 3. Part 1 — the film check

### 3.1 What it is

A **pure function** from a `Timeline` (and, separately, from a composition's HTML and
canvas) to a list of findings. No browser, no model, no I/O, no IR change. It runs in
milliseconds, at compose time and on demand. A finding is a **warning that is a
question**, never a gate on a run (their rule: "fix it, or keep it on purpose and say
why"). The gate is a test: the demo fixture's finding counts are recorded in
`fixtures/demo/expected.json`, and a change that worsens them fails `bun run check`.

Two entry points, because they see different things:

```
src/shared/film-check/
  rules.ts        FilmRule enum, FilmFinding, FilmReport, the thresholds (Direction's own numbers)
  timeline.ts     checkTimeline(timeline, direction): FilmFinding[]     — shots, moves, captions, audio
  composition.ts  checkComposition(html, canvas, direction): FilmFinding[] — type size, the look layer
  words.ts        readingWords() — their regex, verbatim, so the two checks count the same
```

Each file under 200 lines; one rule is one function `(t, d) => FilmFinding[]`, so a rule
has a test of its own and a name in the message.

### 3.2 The shapes (claim in `docs/SCHEMAS.md` under a new "Film check" table)

```ts
// src/shared/film-check/rules.ts
export const FilmRule = z.enum([
  // today, over Timeline v1
  "shot_overlong", "move_imperceptible", "move_lurch", "dead_stretch",
  "caption_flash", "caption_overfull", "caption_at_zero", "last_line_short",
  "first_frame_empty", "blank_span", "film_silent",
  // today, over the composition HTML
  "text_below_floor", "look_missing",
  // IR v2 (reported as `info` until then, never as a fault)
  "monotone_seams", "nothing_new", "title_moves_after_landing", "secondary_too_far",
  // the review stage (§6)
  "beat_mismatch", "face_present", "banned_visible", "dark_void", "hero_small",
]);
export const Level = z.enum(["P0", "P1", "P2", "info"]);   // their ranking, plus info
export const FilmFinding = z.strictObject({
  rule: FilmRule, level: Level,
  atMs: ms, shot: z.string().optional(),
  measured: z.record(z.string(), z.number()),               // the numbers, always
  floor: z.record(z.string(), z.number()),                  // what they were judged against
  /** `t=4.2s · shot-0003 · problem → exact change · what stays` — their line format. */
  message: z.string().min(1),
  /** A mechanical change the loop may apply, when one exists (§5.2). */
  fix: Fix.optional(),
});
export const FilmReport = z.strictObject({
  findings: z.array(FilmFinding),
  counts: z.strictObject({ P0: z.number().int(), P1: z.number().int(), P2: z.number().int(), info: z.number().int() }),
  /** The Direction the thresholds came from, by value, so a report is reproducible. */
  direction: DirectionSummary,
});
```

`Level` collides with `src/cli/finding.ts`'s `Level` (`ok | warn | fail`); the film one is
named `FilmLevel` in code. `avs check-film` maps P0 → fail, P1/P2 → warn, info → ok for
the terminal, so `doctor`'s renderer is reused.

### 3.3 The rules, with their exact predicates

Thresholds are the `Direction`'s own numbers (§4) so the spec and the check cannot
disagree; the defaults named here are `styles/documentary.yaml`'s. Where a number is
HyperFrames' it is cited; where it is ours it says "ours", and §7.2 says how to calibrate.

**Over `Timeline` v1 — buildable today.** Let `S` be the canvas short side, `shots` the
segment's shots in order, `lines = groupIntoLines(captions, direction.captions)`.

| Rule | Predicate | Level | Source | Fix the loop may apply |
|---|---|---|---|---|
| `shot_overlong` | `shot.durationMs > shots.maxShotMs` (9 000); the third and later shot over `shots.hardShotMs` (12 000) | P1; P0 from the third | `film.md`: a scene ≈ 19 words (9 s), at most two may reach 26 words (12 s) | none today (a sentence is a beat); v2: a reveal inside the shot (§3.4). Reported so the script's word budget can be judged |
| `move_imperceptible` | apparent speed `v = max(Δx·W, Δy·H, Δw·W, Δh·H) / (durationMs/1000)` px/s over the shot, with Δ between `from` and `to` in normalised units; `v < motion.kenBurns.minPxPerSecond` (15) | P1 | ours: 8 px/s was invisible, `paceFor` gives ~24 px/s at 1080; 15 sits between | `motion` edit op with the pair recomputed from `paceFor(durationMs)` |
| `move_lurch` | `v > motion.kenBurns.maxPxPerSecond` (160) | P1 | ours: "a 30% push across two seconds is a lurch" | same, clamped |
| `dead_stretch` | `from == to` and `durationMs > 3 000` (nothing else can change inside a v1 shot; captions are exempt as in theirs) | P1 | `craftAudit`: `deadStretchSec: 3`; the last 3 s exempt | `motion` edit op |
| `caption_flash` | a line visible `< 400 ms` when `words ≤ 2`, else `< 0.75 × (500 + 300 × words)` ms | P2 | `craftAudit` floors, verbatim: 0.4 s, 0.75 × (0.5 s + 0.3 s/word) | regroup: raise `captions.maxGapMs` for this run (a Direction knob, §5.2) |
| `caption_overfull` | `words > captions.maxWords` (6) or `chars > captions.maxChars` (42) | P2 | `captions.md`: 4–6 calm; ours for chars | regroup: lower `maxWords` |
| `caption_at_zero` | first cue `startMs < captions.startFloorMs` (100) | P2 | `captions.md`: a caption at 0 s looks pre-existing; start 0.1–0.3 s in | `shots.leadInMs` (300): the fold starts the first narration 300 ms in |
| `last_line_short` | the last line's `endMs − startMs < 2 000`, or the film ends `< shots.tailMs` (1 500) after the last word | P1 | `motion.md`: the film's last line at least 2 s | `retime` the last shot longer (legal: above narration) |
| `first_frame_empty` | no shot with `startMs === 0` | P0 | `craftAudit` | — (an invariant; cannot happen with today's fold, can with v2) |
| `blank_span` | consecutive shots with `next.startMs − (s.startMs + s.durationMs) ≥ 1000/fps` | P0 | `craftAudit` (0.5 s there; ours is one frame because shots abut by invariant) | — |
| `film_silent` | no `audio` track at all, or none with `role: "music"` and the film `> 15 000` ms | P1 for none; P2 for no bed | `sound.md`: a film over 15 s gets a bed; `craftAudit`: `silentFilmSec: 15` | add the style's bed when `styles/<id>.yaml` names one and the file exists |

**Over the composition HTML — buildable today**, run beside `contractProblems()` in the
browser provider and in the test over the golden HTML. Pure string inspection, like the
contract lint:

| Rule | Predicate | Level | Source |
|---|---|---|---|
| `text_below_floor` | any `font: … NNpx` or `font-size: NNpx` on a text element with `NN < 0.026 × S` (28 px at 1080) | P1 | `craftAudit`: `typeFloorFraction: 0.026` |
| `look_missing` | `direction.look.grainPct > 0` and no `#look-grain`; or `vignettePct > 0` and no `#look-vignette` | P2 | ours: the look is part of the spec, so its absence is a finding |

**Needs IR v2 — reported as `info` today, so the list is honest about what it cannot yet see:**

| Rule | Predicate once elements and transitions exist | Why not today |
|---|---|---|
| `monotone_seams` | fewer than `min(3, seams)` distinct `transitionIn.kind` across the film; or more than a third hard cuts | v1 has one seam kind, decided in `motion.ts`, not in the IR. The `info` line today says "every seam is a blur swap" — which is true, and is one of their tells |
| `nothing_new` | the gap between consecutive *events* (a shot start, an element entrance) `> shots.somethingNewMs` (4 000) | an event in v1 is only a shot start, so this equals `shot_overlong`; the rule becomes real when a reveal can sit inside a shot |
| `title_moves_after_landing` | a `TextElement` with a tween whose window starts after its entrance ends | no text elements |
| `secondary_too_far` | a secondary tween travelling outside 50–70% of the hero's distance, or starting outside 100–200 ms after it | one element per shot |

**Needs the review stage (§6):** `beat_mismatch`, `face_present`, `banned_visible`,
`dark_void`, `hero_small` — a frame's content is not in the Timeline.

**Not adopted, and why:** `line_unread` as such — in their check *captions-track text is
exempt*; what it judges is titles, and we have none until B4. `caption_flash` is the
captions-appropriate form. `text_occluded` and the layout family need element boxes (v2).
A score out of ten: never (their rule, and a score finds nothing to fix).

### 3.4 The finding that matters most for our genre

`film.md`: *"Everything on screen in the first quarter of a scene, then frozen, reads as a
slideshow. Reveal each piece when the voiceover names it, across the back half of the
scene; write the voiceover as separate phrases so it has cue points."* We **already have
the cue points** — Whisper's word timings, per beat, in the Timeline. A 9 s shot of one
still becomes a shot where a place name, a date, a figure lands on the word that says it.
That is IR v2's `TextElement` with `startMs` from a cue, and it is why `nothing_new` is
listed above: it is the rule the fold will be built to satisfy. The check ships first so
that when B4 lands, "every shot over 4 s has an event inside it" is a number that moves.

### 3.5 Where the output reaches a person

Four doors, no new table — a report is a pure function of a compose artifact, so it is
recomputable, and ADR 0010 says a derived value needs no column.

1. **The run log and the card.** `compose`'s `run()` calls `checkTimeline()` after
   `buildTimeline()` and reports one `stage:note` per P0/P1 finding plus one summary line
   (`film check: 1 P0, 3 P1, 4 P2 — avs check-film run_x`). The run card already shows
   notes; `report()` in the terminal already prints them. No change to `pipeline/run.ts`.
2. **`avs check-film <runId | timeline.json> [--json] [--html <index.html>]`.** Prints the
   findings in their line format grouped by level, with the measured numbers; `--json`
   emits a `FilmReport`. `src/cli/check-film.ts`.
3. **The chat.** `routeIntent` gains a deterministic `check` kind (`/check`, `check it`,
   `review it`, `what's wrong with it`, `what would you change`) that answers with a
   `ChatMessage { kind: "check", report }` and a card listing findings by level, each with
   its fix when one exists ("apply" stages the edit through the existing door). One pattern,
   one `Intent` kind, one card, one corpus row — the table in `ARCHITECTURE.md` §6.
4. **The gate.** `fixtures/demo/expected.json` gains `film: { P0: 0, P1: n, P2: m }`;
   `test/e2e/demo.test.ts` asserts the mock run's report is not worse, and
   `test/shared/film-check.test.ts` asserts the exact findings over the demo's expected
   timeline. Craft regressions fail `bun run check`; improvements update the numbers in
   the same commit, which is the row in `docs/experiments.md` writing itself.

### 3.6 The one finding that is cheapest to fix and is not a renderer change

`sound.md`: "the viewer notices a silent one before any frame"; music under a voice at
~0.14 volume (≈ −17 dB). The IR already has `AudioTrack.role: "music"` and
`audio-graph.ts` already mixes. What is missing is a file and a line in the fold. A style
names a bed (`sound.bed: assets/music/<name>.mp3`, licence recorded beside it — CC0 or
CC-BY with the credit line, no API, no model), the fold adds one track at `gainDb`
with the style's fades, and `film_silent` stops firing. **This is in slice D2, and it is
the largest single step toward "feels like a film" on the list.** Needs `AudioTrackV2`'s
fades for a clean end; until then the bed is cut at the film's end and the finding says so.

---

## 4. Part 2 — the `Direction`: numbers, not adjectives

### 4.1 Shape

`src/core/direction.ts` owns it (plan 02 §5.1 named it; this is the full shape; `Direction`
and `DirectionSummary` are already reserved in SCHEMAS.md). Every field has a default so
that a `Direction` with nothing but `motion` is complete, and the defaults **are today's
behaviour to the number** — that is the migration test (§8, D2).

```ts
import { z } from "zod";
const ms = z.number().int().nonnegative();
const pct = z.number().min(0).max(100);
const hex = z.string().regex(/^#[0-9a-f]{6}$/iu);
export const Ease = z.enum(["none", "power2.out", "power3.out", "power4.out", "expo.out", "power2.inOut", "power3.in", "back.out"]);

/** LOOK: ground, ink, one accent and where it may appear; type; the medium with its numbers; light and depth. */
export const Look = z.strictObject({
  ground: hex.default("#141210"), ink: hex.default("#f4efe6"), accent: hex.default("#e0a458"),
  /** The accent is rationed: one of these, never "everywhere". */
  accentOn: z.enum(["litWord", "chapterTitle", "none"]).default("litWord"),
  display: z.strictObject({ family: z.string().default("ui-sans-serif"), weight: z.number().int().default(700),
    sizePct: pct.default(5.2), trackingEm: z.number().default(0) }).default({}),
  /** The medium, as a sentence FLUX reads and the numbers the composition applies. */
  medium: z.enum(["photographs", "paper", "paint"]).default("photographs"),
  /** Appended to every image prompt. Today's literal, verbatim, is the default. */
  prompt: z.string().default("cinematic still, muted colour grade, shallow depth of field, natural light"),
  grainPct: pct.default(14), vignettePct: pct.default(28),
  /** What the shot designer may not write, and the vision pass looks for (§4.5). */
  banned: z.array(BannedDefault).default(BANNED_BY_DEFAULT),
});

/** MOTION: eases by role, the camera's speed, the seam. */
export const Motion = z.strictObject({
  eases: z.strictObject({ enter: Ease.default("power3.out"), move: Ease.default("power2.inOut"),
    exit: Ease.default("power2.in"), camera: Ease.default("power2.inOut") }).default({}),
  kenBurns: z.strictObject({
    /** Apparent speed the fold aims for, and the floor/ceiling the check judges by. */
    pxPerSecondAt1080: z.number().default(24), minPxPerSecond: z.number().default(15), maxPxPerSecond: z.number().default(160),
    minZoom: z.number().min(0.01).max(0.5).default(0.05), maxZoom: z.number().min(0.01).max(0.5).default(0.33),
  }).default({}),
  seam: z.strictObject({ kind: z.enum(["cut", "blurSwap", "dip", "crossfade"]).default("blurSwap"),
    outMs: ms.default(180), inMs: ms.default(130), blurPx: z.number().default(8),
    /** 0 = never a hard cut; n = every nth seam stays a cut with a dip before it (v2). */
    everyNthHard: z.number().int().min(0).default(0) }).default({}),
  staggerMs: ms.default(80), exitFraction: z.number().min(0.3).max(1).default(0.5),
});

/** SHOTS: the budget a scene is held to, and the two moments every film has. */
export const Shots = z.strictObject({
  maxShotMs: ms.default(9_000), hardShotMs: ms.default(12_000), maxWordsPerShot: z.number().int().default(19),
  somethingNewMs: ms.default(4_000), leadInMs: ms.default(300), tailMs: ms.default(1_500),
});

export const Captions = z.strictObject({
  maxWords: z.number().int().min(1).max(8).default(6), maxChars: z.number().int().default(42), maxGapMs: ms.default(400),
  sizePct: pct.default(5.2), bottomPct: pct.default(11), restOpacity: z.number().min(0).max(1).default(0.55),
  startFloorMs: ms.default(100), style: z.enum(["lines", "karaoke", "plain"]).default("lines"),
});

export const Titles = z.strictObject({      // v2 (B4); present now so a style can say it
  chapterCards: z.boolean().default(false), entrance: z.enum(["blurIn", "wordsBlurIn", "fade"]).default("wordsBlurIn"),
  holdMs: ms.default(1_800), sizePct: pct.default(7),
});

export const Sound = z.strictObject({
  bed: z.string().optional(),               // path under assets/music/, licence file beside it
  bedGainDb: z.number().default(-17), fadeInMs: ms.default(400), fadeOutMs: ms.default(1_500),
});

export const Direction = z.strictObject({
  motion: z.enum(["still", "animated"]).default("still"),
  look: Look.default({}), move: Motion.default({}), shots: Shots.default({}),
  captions: Captions.default({}), titles: Titles.default({}), sound: Sound.default({}),
});
export const DirectionSummary = Direction.pick({ motion: true, shots: true, move: true });
```

Names to claim: `Look`, `Motion`, `Shots`, `Captions`, `Titles`, `Sound`, `BannedDefault`,
`BANNED_BY_DEFAULT`, `Style` (the YAML file shape: `Direction` plus `id` and `description`),
`FilmRule`, `FilmLevel`, `FilmFinding`, `FilmReport`, `Fix`, `CompareReport`, `ReviewIn`/
`ReviewOut`, `FrameReview`.

GOAL, OUTPUT and TIME from their template are not fields: GOAL is the topic sentence (the
run request), OUTPUT is the format, TIME is `targetMinutes` — all already recorded on the
run. OBJECTS ("every thing the story needs the viewer to recognise") is what the
shot-designer's `imagePrompt` is; it stays per beat, judged by the review stage, not by a
field. QA is the film check's rule list, which reads the same object.

### 4.2 Where it comes from — both, in a fixed precedence

1. **`styles/<id>.yaml`** — data, like `profiles/` and `formats/`; already listed as owed in
   `docs/06-build-order.md`. Parsed by `Style = Direction.extend({ id, description })`.
   `styles/documentary.yaml` is the default and is byte-equivalent to the schema defaults.
   The profiles that today carry a custom `style` string (`hybrid`, `hybrid-fast`, `vertical`,
   `spiderman`: "rain-slick New York at night, muted teal and amber grade") become
   `styles/noir-nyc.yaml` with that string as `look.prompt`, and the profiles say `style: noir-nyc`.
2. **The run request** — `avs run --style <id>`, and from the chat the words that choose
   `motion` (B3's `ANIMATED`); a `style` word comes later and is `unknown` until then.
3. **The direction agent** (§7.1) — a *partial* `Direction` that the style's values fill,
   when a model is available and the run is animated. Never on the still path.
4. **An edit** — the `style` op (plan 02 §5.3) and, new, `{ op: "direct", path, value }`
   for a Direction knob the loop or a person changes on one run ("captions.maxGapMs: 600").
   Folded like any op; `checkOp` validates the path against the schema.

The **resolved value** is what is recorded (`runs.direction`, JSON) and what reaches
`request.direction` — never the style id alone, because the file can change after the run.

### 4.3 How it reaches each consumer, and the hash

| Consumer | How it arrives | How it reaches `artifactId` | Compatibility guarantee |
|---|---|---|---|
| **image prompts** (`ollama/qwen-beats`) | `applyBrief()` (`src/cli/apply-brief.ts`, which already rewrites provider params from the brief) sets `providers.ollama/qwen-beats.style = direction.look.prompt` and a new `avoid = banned.flatMap(words)` param | `paramsHash`, as today | the default style's `prompt` is today's literal, so `paramsHash` is unchanged for an unstyled run; `avoid` defaults to the same list the schema defaults carry. Test: the demo's beats `artifactId` before and after |
| **the compose fold** | `RunContext.request.direction`, beside `edits` (plan 02 §5.1) | `compose.plan()` puts `direction` in the unit input **only when it differs from the default still Direction** (`isDefaultStill()`); otherwise omitted | the demo's compose `inputHash` is byte-identical — the test plan 02 names, kept |
| **the composition HTML** | `toComposition(timeline, { direction })` — grain %, vignette %, caption size/bottom/opacity, seam numbers, eases replace the constants in `composition.ts` and `motion.ts` | through compose's input (the Timeline the provider renders is already hashed); **and** `browser/hyperframes` 1.2.0 → 1.3.0 because its logic changes | golden HTML test: the default Direction renders byte-identical HTML to 1.2.0 |
| **the ffmpeg path** | `ass.ts` reads `captions.*`; `kenburns.ts` reads `move.kenBurns.*` | same as compose | the ASS file for the demo is byte-identical under the default |
| **the film check** | thresholds are read from the same object | — | one source: the spec and its QA cannot disagree |

`kenBurnsPair()` and `paceFor()` take their numbers from `direction.move.kenBurns`;
`groupIntoLines()` from `direction.captions`; `motionScript()`'s `SWAP` from `direction.move.seam`.
None of those files changes behaviour under the default; each gains a parameter.

### 4.4 Why not a prompt, and why not a profile

A style string in a profile is where it was, and it is why the look lived in four
adjectives. A profile chooses models; a format chooses a canvas; a style chooses a film.
Three data seams, three questions. The agent writes a partial because the thing a 7B is
good at here — turning "the deep sea" into "ground #06121a, accent #7fd1c3, prompt: 'deep
water, bioluminescence as the only light, no surface'" — is small, closed, mechanically
judged, and wrong-by-default when it is left to the model's own taste.

### 4.5 The BANNED list as data, and what can enforce it

```ts
export const BannedDefault = z.strictObject({
  id: z.string(),                   // "dark-void", "glow", "particles", "mesh-gradient", "centred-fade-up", …
  says: z.string(),                 // one sentence for a pack ("a black or dark navy void as the ground …")
  words: z.array(z.string()),       // vocabulary a shot designer may not write: ["void", "glowing", "neon", "particles", "floating", "orbs", "lens flare", "bokeh lights"]
  visual: z.boolean(),              // the review stage asks about it (§6)
});
```

`BANNED_BY_DEFAULT` is their list, transcribed, in `src/core/direction.ts`; a style's
`look.banned` adds to it (a film's list grows; a style never removes a default — the rule
`banned` entries are additive is a `styles:check` gate rule).

Enforcement, by what it costs, honestly:

| Layer | What it catches | Cost | Is it enforcement? |
|---|---|---|---|
| **prompt-vocabulary lint** on the shot designer's output (`words`) — a `check()` in the beats provider; a hit quotes the line and the banned word back through `composeRetry()` once, then falls back to the sentence text with the style appended | a 7B writing "glowing particles drift through a dark void" — which it does, left alone | one extra model call per hit, no render | yes, mechanically, for the words |
| **structural impossibility** in the fold | "everything centred, everything fading up at once, titles that keep drifting" — the fold has no such defaults: entrances are chosen from a seeded set per section (B4), a landed title is `set`, captions sit low | nothing | yes, by construction; the HTML check's `look_missing` and v2's `monotone_seams`/`title_moves_after_landing` watch it |
| **a negative prompt** | — | — | **no.** FLUX.2-klein is guidance-distilled; mflux exposes no negative prompt and "no glow" in a prompt is a request, not a constraint. Not done |
| **the review stage** (§6): `dark_void` from luminance, `banned_visible` from the vision model's closed enum | the image FLUX made anyway | §6 | detection, not prevention — which is all their harness has too |

---

## 5. Part 3 — the loop

### 5.1 Shape

`avs review <runId> [--passes 2] [--apply] [--json]` in `src/cli/review.ts`, a plain
function, no agent in the driver (ADR 0013 stands here: the loop is code; a model may
*propose* a fix, never drive the loop).

```
review(run, passes):
  report = checkTimeline(compose artifact of run) + checkComposition(html) + review-stage findings if present
  print report; if no P0 and no P1: stop ("nothing to fix")
  fixes = report.findings.flatMap(f => f.fix ?? [])          # only mechanical fixes
  if fixes empty: stop ("findings have no mechanical fix; they are for a person")
  ops = dedupe(fixes)                                         # EditOps + `direct` ops, ≤ 6 per pass
  if not --apply: print the ops as a staged plan and stop
  stage ops as edit_nodes (evidence: "film-check@<rulesHash>"), submitEdit → avs redo compose … (or redo image when a reprompt is among them)
  wait for run:end; report2 = check(new run)
  print compare(run, newRun)
  stop when: report2 has no P0/P1 · or counts did not fall · or passes exhausted
```

What a pass may change — **only what costs compose+render or one image**:

| Allowed | Costs | Via |
|---|---|---|
| a Direction knob (`captions.maxGapMs`, `shots.leadInMs`, `move.kenBurns.*`, `look.grainPct`) | compose + render | `direct` op |
| a shot's motion pair | compose + render | `motion` op (exists) |
| a shot's length upward (last line, tail) | compose + render | `retime` op (exists) |
| one beat's image prompt | one FLUX image (~24 s + ~30 s load) + compose + render | new `reprompt` op `{ op: "reprompt", shot, prompt }`; `image.plan()` reads `edits.shots[id].prompt` so one unit's `inputHash` changes and the rest are reused |
| the bed on/off | compose + render | `direct` op on `sound.bed` |

Never changed by the loop: the script, the beat split, the narration, the model, the
style file. "Make the script shorter" is a finding for a person, with the number.

### 5.2 The fix table

`src/shared/film-check/fixes.ts`: `fixFor(finding, direction): Fix | undefined`, where
`Fix = { op: EditOp | DirectOp, why: string }`. The mapping is the last column of §3.3's
table. A rule without a mechanical fix has none, and the report says "for a person". The
table is data a test enumerates: every `FilmRule` either has a fix or is listed in
`NO_MECHANICAL_FIX` with a reason, so adding a rule without deciding is a failing test.

### 5.3 Seeing what changed: `avs compare <runA> <runB>` (owed in `06-build-order.md`)

`src/cli/compare.ts` prints a `CompareReport`: the two film reports side by side with
counts and a delta per rule; the Direction diff by path (`captions.maxGapMs 400 → 600`);
per-shot: duration, move speed, image `artifactId` changed or reused, caption line count;
the edit ops between the two nodes; and `avs diff-prompts` inline when the instruction
hash differs. The chat card for a review pass says the short form: `pass 2: 1 P0 → 0,
3 P1 → 1 · regrouped captions · shot 4 regenerated · 12 units reused`. Attribution is
free: each run row holds its Direction and folded edits; the manifest holds what was
reused.

### 5.4 What triggers a second pass

Never automatically from a chat render. `avs review --apply` from the CLI, or the chat
card's "fix these" (which stages the ops and asks "render it?", the existing two-step).
The reason: a pass costs a minute of render on a 45 s film and a minute more per image,
and one render at a time is the rule — the loop must not start a run while one is going
(`live.list()` busy → refused, as for generate).

---

## 6. Part 4 — looking at the images

### 6.1 Is a local vision pass affordable?

Memory: `render` runs after `image`, so FLUX (6.5 GB) has unloaded; the browser is 0.8 GB.
A vision model in Ollama: `qwen2.5vl:3b` ≈ 3.2 GB q4, `moondream` ≈ 1.7 GB, `minicpm-v`
≈ 5.5 GB; none is on this machine yet (`ollama list`: qwen2.5:7b, nomic-embed-text). All
fit the 11 GB budget alone; declared `heavy: true` anyway so the Governor serialises it
behind FLUX and qwen. Time: a 3B VLM on an M4 at 512 px is a few seconds an image — **to be
measured in the spike, not assumed** (`experiments.md` row required); fourteen images is
on the order of a minute, on a render that already costs twenty. Affordable.

### 6.2 The stage, so the answers are artifacts

`bun run gen:stage --kind review --upstream image,beats` — a leaf stage (compose does not
depend on it, so a review failure never blocks a render), one unit per beat, output
persisted like any artifact (ADR 0010: a model's description of an image is a fact about
the run and belongs in a row). Two real providers justify the stage (ADR 0011):

- `ffmpeg/luminance` (`gen:provider --stage review --id ffmpeg/luminance`) — no model.
  `ffmpeg -i img -vf signalstats -f null -` gives `YAVG`/`YMIN`/`YMAX` per frame for ~50 ms.
  `dark_void` = mean luma under 12% and more than 70% of pixels under 8% (ours; calibrate on
  the fixture set). Also the cheap `hero_small` proxy: edge density concentrated in a
  central box under 40% of the frame — a guess to be measured, listed as `info` until it is.
- `ollama/qwen-vl` (`gen:provider --stage review --id ollama/qwen-vl`) — the model.
  `chat()` in `shared/ollama.ts` gains an `images` field (Ollama's API takes base64; a
  ten-line change). The prompt is a pack, `agents/frame-reviewer/AGENT.md`, with its eval.
- `mock/review` for CI.

```ts
export const ReviewIn  = z.strictObject({ imagePath, beatText, imagePrompt, avoidFaces: z.boolean(), banned: z.array(z.string()) });
export const ReviewOut = z.strictObject({
  /** "Describe this as a stranger would, in one sentence, naming every object." — review.md step 1. */
  description: z.string(),
  subjects: z.array(z.string()).max(6),
  faceVisible: z.boolean(), textVisible: z.boolean(),
  /** Closed: the ids of `banned` the model says it sees. An enum, so it cannot invent one. */
  bannedSeen: z.array(z.string()),
  luma: z.strictObject({ mean: z.number(), darkFraction: z.number() }).optional(),   // from the ffmpeg provider
});
```

`beat_mismatch` is computed afterwards, not asked: `cosine(embed(description), embed(imagePrompt))`
with `nomic-embed-text` (already here) under a floor calibrated on the labelled set —
the same retrieval idea `hybrid/photo-or-generate` uses, now pointed at our own output.

### 6.3 What it can and cannot catch

Catches, with a number: a face when `avoidFaces` (P0 — a continuity error), rendered
gibberish text (P1 — FLUX's tell), a frame about something else than its line (P1),
a dark void (P1), the banned defaults a 3B can name (glow, particles, neon). Does not
catch: whether the frame is beautiful, whether a mirror reads as a mirror, composition.
And a 3B VLM hallucinates — so **the pack ships with `eval/cases.yaml` of twenty labelled
frames** (ten from `fixtures/spiderman/images`, ten generated and hand-labelled) and the
stage is routed in `hybrid*` profiles only when its latest result clears
`threshold: { precision: 0.8 }` for `faceVisible` and `dark_void`. Until then the
luminance provider runs alone, which costs nothing and lies about nothing.

### 6.4 If it is not affordable

Then the review stage is `[ffmpeg/luminance]` only — it still gives `dark_void` and the
thumbnail check — and the embedding mismatch is unavailable (no description without a
model). That is the cheap substitute, and it ships first inside D4 regardless.

---

## 7. Part 5 — an eval beside everything that writes

| Writer | Corpus | Judge (mechanical unless said) | Where |
|---|---|---|---|
| `agents/shot-designer` | 20 narration lines across three topics, with `avoidFaces` on and off | no proper noun from the line; no `banned.words`; has a subject, a setting and a light word (`light|lit|sun|dusk|lamp|overcast|…`); ≤ 40 words; no "text", "sign", "caption" | `agents/shot-designer/eval/cases.yaml`; `bun run eval shot-designer` (plan 01 A2's runner) |
| `agents/direction` (§7.1) | 20 topics × 2 phrasings | every number inside its schema range; hex colours; ground/ink contrast ≥ 4.5:1; no banned id removed; `prompt` ≤ 30 words, no banned word | `agents/direction/eval/cases.yaml` |
| `agents/frame-reviewer` | 20 labelled frames | precision/recall on `faceVisible`, `textVisible`, `dark_void`; cosine mismatch against the labels | `agents/frame-reviewer/eval/` |
| the film check | 8 synthetic timelines each built to trip exactly one rule, plus the demo | the rule fires, with the measured number in `measured`; nothing else fires | `test/shared/film-check.test.ts` |
| `styles/*.yaml` | every file | parses as `Style`; `banned` only adds; the default style equals the schema defaults by deep-equality | `bun run styles:check` (gate in `check`) |
| captions grouping | the demo's 117 cues | zero `caption_flash`, zero `caption_overfull` under the default; counts recorded in `expected.json` | the e2e baseline |

### 7.1 The direction agent (plan 01's A6, now specified)

`agents/direction/AGENT.md`: input `{ topic, language, canvas, sourcesExcerpt, wordsUsed }`,
output `withEscape(Direction.deepPartial())`; `check()` is the judge column above plus
"never removes a banned default". References: `references/documentary.md` (the genre's
numbers as prose, §2), `references/look.md` (their word→number table), `references/banned.md`
(rendered from `BANNED_BY_DEFAULT` by `gen:rules`, so the pack and the code cannot
disagree). Rules file `rules/film.md` is generated from the `FilmRule` thresholds the
check enforces — the model is told the numbers it will be judged by, which is plan 01 §3.5's
lesson arriving here. Deterministic default when it does not run: the style file. It is
invoked at generate time inside the chat door for an animated run (latency hidden behind
the render), never on the still path, never while busy.

### 7.2 Calibration is an experiment, not a guess

Three thresholds are ours and unmeasured: `minPxPerSecond` (15), `dark_void` (12% / 70%),
the mismatch cosine floor. Each gets a `docs/experiments.md` row in the slice that
introduces it, measured on the fixture set, before it is a default in
`styles/documentary.yaml`. A threshold without a row is a `TODO` the style file comments.

---

## 8. Slices. Each ends green and shows something a person can see.

| # | Slice | First failing test | Visible | Size |
|---|---|---|---|---|
| **D1** | **The film check.** `src/shared/film-check/{rules,timeline,composition,words}.ts`; `checkTimeline()` called in `compose.run()` with findings as `stage:note`s; `avs check-film`; the chat `check` intent + card; `fixtures/demo/expected.json.film` + the e2e assertion. Thresholds are constants in `rules.ts` this slice (the `Direction` arrives in D2 and takes them over — `rules.ts` reads from a `DEFAULT_THRESHOLDS` object whose shape is already `Shots`/`Captions`/`Motion.kenBurns`, so D2 is a rename, not a rewrite). | `test/shared/film-check.test.ts`: **"a 14 200 ms shot with a from→to of 12% yields `shot_overlong` {durationMs: 14200, floor 9000} and `move_imperceptible` {pxPerSecond: 9.1, floor 15}, in that order, and nothing else"**; "the demo's expected timeline yields exactly the findings in expected.json"; "two abutting shots yield no `blank_span`; a one-frame gap does"; "`readingWords('Mallory's 1924 attempt')` is 3" | `avs run fixtures/demo --profile mock` prints `film check: 0 P0, 2 P1, 1 P2`; `avs check-film run_x` lists them with numbers; typing `check it` in the chat shows the card | 1½ days |
| **D2** | **The Direction and `styles/`.** `src/core/direction.ts`; `styles/documentary.yaml`, `styles/noir-nyc.yaml`; `styles:check`; `runs.direction` + `request.direction` (plan 02 §5.1); `applyBrief` sets the beats `style`/`avoid` params; `toComposition`/`motionScript`/`groupIntoLines`/`kenBurnsPair`/`ass.ts` read their numbers from it; the music bed in the fold + `assets/music/` with a licence file; `browser/hyperframes` → 1.3.0, `ffmpeg/kenburns` → 1.4.0. | `test/core/direction.test.ts`: "`Direction.parse({})` deep-equals `styles/documentary.yaml`"; `test/stages/compose-compat.test.ts`: **"the demo's compose `inputHash` and beats `paramsHash` are unchanged under the default style"**; `test/shared/composition.test.ts`: "the golden HTML is byte-identical under the default Direction, and `grainPct: 0` removes `#look-grain`"; "a style with a bed adds one `music` track at −17 dB and `film_silent` no longer fires" | `avs run fixtures/demo --profile fast --style noir-nyc` renders with the other grade and a bed under the voice; `avs check-film` reads thresholds from the style | 2 days |
| **D3** | **The loop and compare.** `fixes.ts` + `NO_MECHANICAL_FIX`; the `direct` and `reprompt` ops end to end (`edits.ts`, `edit-parse.ts`, `edit-check.ts`, `describe-op.ts`, the fold, `image.plan()`); `avs review`; `avs compare`; the chat card's "fix these". | `test/shared/film-fixes.test.ts`: "every `FilmRule` has a fix or a reason"; `test/core/edits.test.ts`: "`reprompt` changes exactly one image unit's `inputHash`"; `test/cli/review.test.ts` (mock profile): **"a demo run with a forced `caption_flash` yields a plan of one `direct` op; after `--apply` the second run's P2 count is lower and `compare` prints the delta"** | `avs review run_x --apply` renders a second pass and prints `pass 2: 3 P1 → 1`; the chat shows the same line | 2 days |
| **D4** | **The review stage.** `gen:stage review`; `gen:provider` ×3 (`ffmpeg/luminance`, `ollama/qwen-vl`, `mock/review`); `images` on `chat()`; `agents/frame-reviewer/` with its labelled corpus; `beat_mismatch`/`face_present`/`banned_visible`/`dark_void` join the report; routed in `hybrid*` only when the eval clears its threshold. **Spike first (½ day):** pull `qwen2.5vl:3b`, time it on ten frames, row in `experiments.md`. | `test/stages/review.test.ts`: "one unit per beat, reused on redo"; `test/providers/review-luminance.test.ts`: "a black PNG with a 10% grey square yields `dark_void`; a mid-grey one does not"; `test/providers/review-qwen-vl.test.ts` (fake model): "`bannedSeen` outside the enum is a parse error, retried once" | `avs check-film` says `shot-0004 · face visible, direction says none → reprompt`; `avs review --apply` regenerates that one image | 2½ days incl. spike |
| **D5** | **Evals on the writers, and the direction agent.** `agents/shot-designer/eval/`; `gen:rules` writes `rules/film.md` and `references/banned.md` from the code; `agents/direction/` with its corpus; the vocabulary lint + one retry in the beats provider. Depends on plan 01 A2 (the runner); until A2 lands, the corpora exist and `agents:check` only requires their presence. | `test/providers/beats-ollama.test.ts`: **"an imagePrompt containing 'glowing particles' is retried with the banned word quoted, then falls back to the line text"**; `test/scripts/gen-rules.test.ts`: "`rules/film.md` names every `FilmRule` threshold" | `bun run eval shot-designer` prints its number; editing the pack and not re-running fails `agents:check` | 1½ days |

D1 is independent of plans 01 and 02 and can start now. D2 is plan 02's B2 Direction
half without IR v2. D3 needs D1+D2. D4 needs D1 and the stage generator. D5 needs plan
01 A2. B4 (titles) is where `nothing_new` stops being `info` — this plan makes B4
measurable before it is built.

New gates: `styles:check`. New generators used: `gen:stage` ×1, `gen:provider` ×3. New
CLI: `check-film`, `review`, `compare`. New intent: `check`. New ops: `direct`, `reprompt`.
New table columns: `runs.direction` (plan 02). No new tables. Nothing in `src/core/` beyond
`direction.ts` and the `request.direction` field; nothing in `src/pipeline/`.

---

## 9. What it costs on this machine

| Thing | Memory | Time | When |
|---|---|---|---|
| film check | none | milliseconds | every compose; on demand |
| luminance review | none (ffmpeg) | ~50 ms an image | after image, every run |
| vision review | ~3.2 GB, serialised, after FLUX unloads | seconds an image, to be measured; ~1 min a film | hybrid profiles, once its eval passes |
| a loop pass, compose+render | browser 0.8 GB | ~1 s per second of film at 1080p (B1's number) | `avs review --apply` only |
| a loop pass with one reprompt | FLUX 6.5 GB, serialised | +~1 min (load + one image) | same |
| direction agent | qwen 4.8 GB, inside the generate door | ~3 s | animated runs, not busy |

A two-pass review of a 45 s film is three to four minutes. Nothing here runs beside a
render, and the chat refuses a pass while one is going.

---

## 10. ADR 0020 — Quality is measured, not asserted

```
# 0020 A film check, a typed Direction and a bounded review loop — extends 0013, 0016, 0019
Status: accepted

Decision: Craft is measured by a pure film check over the Timeline and the composition
HTML, reported as ranked findings with their numbers, never as a score and never as a
gate on a run; the demo's finding counts are a test. The spec is a typed Direction —
numbers, not adjectives — loaded from styles/*.yaml, refined by an agent on animated
runs, recorded by value on the run, and reaching image prompts through provider params,
compose through its unit input (omitted when default), and the composition through the
builder; the check reads its thresholds from the same object. A second pass is driven by
code (avs review) over avs redo, may change only what costs compose+render or one image,
stops when nothing P0/P1 remains or counts stop falling, and is shown as avs compare. A
review stage looks at the generated frames: an ffmpeg luminance pass always, a local
vision model when its labelled eval clears a threshold. Every writer ships a corpus.

Why: the reference films are made by a loop with measurement in it; ours was one pass
with none, and the person watching was the only detector. The repo's own evidence says
the instruction, not the model, is the lever — which is useless without a measurement
to move it against. The genre gap (motion graphics against narrated stills) is stated in
the plan and not pretended away: the harness closes the slideshow, the look, the captions,
the silence and the mismatched image; it does not write a story arc or make a still read.

Consequence: src/shared/film-check/, src/core/direction.ts, styles/, a review stage with
three providers, avs check-film/review/compare, a check chat intent, direct and reprompt
edit ops, styles:check. No new tables; runs gains direction. The loop never runs while a
render is going and never changes the script, the split, the narration or a style file.
Thresholds that are ours (not HyperFrames') carry an experiments.md row before they are
defaults.
```

---

## 11. What could go wrong, and the cheapest early test

| Risk | Cheapest early test |
|---|---|
| the check flags everything and is ignored | D1's demo baseline: if the default documentary style yields more than ~3 P1 on the demo, the thresholds are wrong, not the film; calibrate before the card ships |
| `move_imperceptible`'s 15 px/s is wrong in either direction | three renders of one shot at 8, 15, 24 px/s looked at by a person; the row in `experiments.md` |
| the Direction defaults drift from today's constants and every artifact goes stale | the byte-identity tests in D2 are written before any constant moves; run against the latest real run's manifest before merging |
| the loop oscillates (a fix for `caption_flash` causes `caption_overfull`) | the stop rule "counts did not fall" plus `passes: 2`; the D3 test asserts termination on a crafted pair of conflicting findings |
| `reprompt` regenerates a worse image | the second image is a new artifact beside the first; undo is a cache hit; `compare` shows both paths |
| the 3B VLM is too slow or too wrong | the ½-day spike measures both on ten frames before any repo code; the stage ships with luminance only if either is bad |
| the vision pass runs beside FLUX | `heavy: true` and the stage downstream of `image`; the Governor serialises; `footprint` during the first hybrid run |
| the bed's licence | a `LICENCE.md` beside each file in `assets/music/`, CC0 preferred; `styles:check` fails on a bed with no licence file |
| a style file becomes a second prompt nobody evals | `look.prompt` ≤ 30 words (schema); the shot-designer eval runs under every style in `styles/` |
| `rules.ts` crosses 200 lines | one rule per function, the table of thresholds in `direction.ts`; `timeline.ts` and `composition.ts` split by what they read |
