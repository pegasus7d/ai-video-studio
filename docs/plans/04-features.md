# Plan 04 — Features: what to take from HyperFrames and OpenMotion, and the editing verbs

*Plan only. Nothing here is built. Sequenced against `01-agents.md` (A0, A1 done),
`02-animation.md` (B1 done; IR v2 designed, not built) and `03-direction.md` (D1 done —
the film check; D2 Direction not built). This plan does not re-plan any of them: where an
item below is already specified there, it is referenced, and the slice here says only what
is needed to land it tonight without the parts that are not built.*

**Written against:** commit `ea6a6d5`; `src/core/timeline.ts` v1; `src/core/edits.ts`
(`retime`, `cut`, `caption`, `motion`, `level`); `src/shared/film-check/*` (D1);
`src/shared/composition.ts` + `composition/{motion,caption-lines,contract,transform}.ts`;
`src/providers/render/browser-hyperframes.ts` 1.2.0, `ffmpeg-kenburns.ts` 1.2.0;
`~/Desktop/hyperframes-reference` (`skills/hyperframes/{SKILL,references/*}.md`,
`registry/`); `~/Desktop/openmotion-reference` (`library/templates/catalog/` — 287
templates, measured below; `library/design/skills/*`; `studio/tests/e2e/*`).

---

## 0. The decision in one paragraph

"All the features of HyperFrames and OpenMotion" is not a thing one night delivers, and
pretending it is would spend the night on breadth. What is true: the two products share
one idea we have already adopted — a film is a function of timeline time — and most of
what they add on top is either **craft numbers** (which our film check can measure and our
fold can apply), **editing verbs** (which our typed edit DAG can carry, cheaply, as new
ops), or **product surface** (a Studio, a catalogue, an account) that contradicts
chat-first and zero-cost. So the night is ordered by what the check says we get wrong and
by what a person most often cannot *do* to a film afterwards: a **music bed** (`film_silent`
on 6 of 8 films), **trim** (the most-missed verb; `last_line_short` on 7 of 8), a
**readable `motion.md` of every run** (so each slice is reviewable in text, unattended), a
**reveal inside the shot** (the real fix for the slideshow and `shot_overlong`), **replace
one image**, **seams with a cause**, then split/merge/reorder, reframe, a contact sheet,
`compare`, a read-only timeline strip, the vertical safe zone. The IR moves by **narrow,
additive v1.5 fields** (audio in/out/fades/loop, a per-seam transition, text overlays on a
shot), not by IR v2 — v2 stays designed and is the generalisation after two real overlay
kinds exist (ADR 0011). On OpenMotion's 287 templates the honest answer, measured: they
*can* be seeked by our renderer, but they contain nothing a documentary of stills can use
and cannot be vendored; we adopt their **format** and three ideas and say so plainly (§5).
If everything else slips: **do the music bed first** (§3, F1).

---

## 1. What orders the list

The film check over the last eight films (coordinator's counts), and what moves each:

| Finding | Count | What moves it | Item |
|---|---|---|---|
| `move_imperceptible` P1 | 17 | already addressed by `paceFor` (`1808677`) for new runs; the remaining fix is a `motion auto` op that recomputes a shot's pair from `paceFor` | F8 |
| `caption_flash` / `caption_at_zero` / `caption_overfull` P2 | 17 / 7 / 5 | the coordinator is fixing these in the fold now — **assumed done**; nothing here touches them except the last-line hold | — |
| `last_line_short` P1 | 7 | a 1.5 s tail on the last shot and the last line held to the film's end | F2 |
| `film_silent` P2 | 6 | a bed under the voice | **F1** |
| `shot_overlong` P1/P0 | 6 | a reveal inside the shot, timed to the spoken word | F4 |
| `monotone_seams` info | every film | seams recorded in the IR with a cause rule; the check becomes real | F6 |
| `nothing_new` info | every film | overlays are events; the check becomes real | F4 |

Two things the check cannot count but every real film has shown: **a wrong picture** (FLUX
drew something else; a face where none was asked) — the fix is F5, replace one image — and
**nothing a person can do when "it's too long"** except delete a scene — F2.

---

## 2. The IR question, settled for tonight: v1.5, not v2

Plan 02 §3 designs v2: elements with frames, z-order and property tweens, a caption track,
`upgrade()`, `requirements()`, `hybrid/by-need`. It is right and it is two days. Tonight's
items need three narrow things from the IR, and each is **additive and defaulted** on
`version: 1`, so every persisted compose artifact still parses and no field of v1 moves:

| Addition | On | Fields | Needed by |
|---|---|---|---|
| audio in/out-point, edge fades, loop | `AudioTrack` | `inMs` (0), `outMs?`, `fadeInMs` (0), `fadeOutMs` (0), `loop` (false) | F1 bed, F2 trim |
| a text overlay | `Shot.text[]` (max 3) | `TextOverlay { id, text, role, startMs, durationMs, entrance, anchor, accentWord? }` | F4 reveal/titles |
| the seam into a shot | `Shot.transitionIn` | `Transition { kind, durationMs }` | F6 seams |

Why this is honest under ADR 0011 (build two, then generalise): a `TextOverlay` is one
element kind with one placement vocabulary; v2's `Element` with a normalised `Frame` and
`Tween[]` is the generalisation, and `upgrade(v1.5)` maps `text[]` → `TextElement`,
`transitionIn` → `transitionIn`, `AudioTrack` fields → `AudioTrackV2` **unchanged** — so
nothing built tonight is thrown away when v2 lands. The one rule: **no field below may be
read by a renderer without a default**, so a v1 artifact and a v1.5 artifact render the
same under the same renderer version. `parseTimeline` of a recorded v1 fixture is the test.

What ffmpeg does with what it cannot draw: text overlays it burns through ASS (plain but
present); `transitionIn` other than `cut` it renders as a cut **and reports it** in a
stage note and in `RenderOut.seamsFlattened` — not a refusal (the ffmpeg path must keep
working; plan 02's refusal is for v2 *requirements*), and not silent. Both renderers bump
`meta.version` whenever their logic changes, whether or not their bytes do.

Which items need **v2 proper**: none of F1–F12. The title *card* as its own shot (a ground
with no image), a lower third with a frame, a second image composited over the first, 2.5D
parallax — those are v2 and are listed in §6 as deferred.

---

## 3. The ordered list

Sizes are hours of unattended agent work including the test, the gates and the docs line.
The night is realistically **F1–F4** (~10 h); F5–F8 the morning; the rest is the next
session's list. Each item ends green, commits on its own, and leaves a line in
`docs/experiments.md` where it introduces a number. Order is the order to work.

### F1 — Music bed under the voice · 3 h · no v2 · **first**

**Theirs.** `sound.md`: "a film over about 15 s that tells something gets a music bed";
"music under a voice sits around 0.14 volume" (≈ −17 dB); `film.md`: "loop the bed to the
film with a 0.4 s fade-in and a 1.5 s fade-out; enter at the track's strongest bar"; and
the rule that stops the trap: "with no music source, deliver silent and say so in one line
with how to add one. Do not spend the run building an audio chain or writing music in
code: nobody can hear whether it is good."

**Ours.** `AudioTrack.role: "music"` exists; `audio-graph.ts` mixes with `adelay` +
`amix normalize=0`; `ffmpeg.ts` has a *second* copy of the mixing logic
(`buildAudioFilters`). No file, no fold line, no in/out, no fades.

**Why.** `film_silent` P2 on 6 of 8; plan 03 §3.6 calls it "the largest single step toward
'feels like a film' on the list", and it needs no model and no browser.

**Slice.**
1. `src/core/timeline.ts`: `AudioTrack` gains `inMs: ms.default(0)`, `outMs: ms.optional()`,
   `fadeInMs: ms.default(0)`, `fadeOutMs: ms.default(0)`, `loop: z.boolean().default(false)`;
   refine `outMs > inMs`.
2. `src/shared/audio-graph.ts` becomes the **one** filter builder both renderers call:
   `audioFilter(tracks, inputOffset)` emits per track
   `aresample=48000[,aloop=loop=-1:size=2e9][,atrim=start=in:end=out,asetpts=PTS-STARTPTS][,afade=t=in:d=][,afade=t=out:st=:d=],adelay=…[,volume=…]`
   then `amix=inputs=n:normalize=0`. `ffmpeg.ts`'s `buildAudioFilters` is deleted and
   `buildRenderArgs` calls the shared one with `inputOffset = shots.length`.
3. `src/stages/compose/audio.ts` (new, the fold is at 131 lines): `bedTrack(bed, totalMs)`
   → `{ id: "bed", assetId: "music-bed", role: "music", startMs: 0, gainDb: -17, inMs: 0,
   outMs: totalMs, fadeInMs: 400, fadeOutMs: 1500, loop: true }`. The −17 and the fades are
   constants here until `Direction.sound` (plan 03 D2) takes them over.
4. **Where the bed comes from, in precedence:** `edits.video.music === "off"` → none;
   `edits.video.music = <path>` (an attached track, F1's `music` op) → that file; else
   `assets/music/default.{mp3,m4a,wav}` if the file exists. `compose.plan()` resolves it and
   puts `{ bed: { asset: <path relative to artifactsDir>, hash: <sha256 of the file>, gainDb } }`
   into the unit input **only when a bed resolves** — so a run with no bed has a
   byte-identical input and every existing compose artifact stays fresh. The file's hash
   in the input is what makes swapping the file invalidate correctly. No new table column.
5. `Edits` gains `video: z.strictObject({ music: z.union([z.literal("off"), z.string()]).optional(), musicGainDb: z.number().optional() }).default({})`;
   `EditOp` gains the first ops **without a shot**: `{ op: "music", on: "off" | <asset> }`
   and `{ op: "music", level: "louder" | "quieter" }` (±3 dB from −17, clamped [−40, 0],
   folded cumulatively — canonical because the fold sums). `foldLog` branches on video ops
   before `shots[op.shot]`; `checkOp` accepts them with a run present; `parseInstruction`
   gets a video-level branch *before* the "names a shot" guard; `describeOp` says
   "Music off" / "Music quieter (−20 dB)"; `intent.ts` corpus rows.
6. `assets/music/README.md` (what goes here, CC0 or CC-BY with the credit line, one file
   named `default.*`) and a `LICENCE.md` template. **Tests use a synthesised 3 s sine
   written by ffmpeg in `beforeAll`** (the `ffmpeg` skip pattern), never shipped as the
   default. If the implementer can fetch a CC0 track tonight (freepd.com is CC0; record
   title, URL and licence in `LICENCE.md`), do; otherwise the finding stands, and the
   check's message already says how to add one. Do not synthesise a bed as the default.
7. `browser/hyperframes` → 1.3.0, `ffmpeg/kenburns` → 1.3.0 (logic changed). `film_silent`
   stops firing when a bed is present. `docs/10-editing.md` and `11-chat.md` gain the rows.

**Sentences.** `add music` (with an attached audio file, or the default; refused with the
README's line when neither exists) · `no music` / `music off` · `music quieter` /
`music louder` · `use the attached track as the bed`.

**First failing test.** `test/shared/audio-graph.test.ts`: *"a looped track with in 0, out
48 300, fades 400/1 500 and gain −17 produces `aloop`, `atrim`, two `afade`s and `volume`
in that order, and `buildRenderArgs` for the same timeline contains the identical chain"*;
`test/stages/compose-bed.test.ts`: *"with a bed input the timeline has one `music` track
spanning the film at −17 dB and `checkTimeline` has no `film_silent`; without one the
demo's compose `inputHash` is unchanged"*; `test/core/timeline.test.ts`: *"a recorded v1
track without the new fields parses with defaults; `outMs ≤ inMs` is refused"*;
`test/shared/edit-parse.test.ts`: *"`no music` → `{op:"music", on:"off"}` with no shot
named"*.

**Re-render cost.** compose + render.

### F2 — Trim, the tail, and the last line held · 2 h · no v2

**Theirs.** HyperFrames' format trims media with `data-media-start` / `data-duration`;
OpenMotion Studio trims an edge or "to playhead" (`timeline-trim-snap.mjs`,
`trim-to-playhead.mjs`), and its one hard rule is that the playhead and the untouched
clips stay where they were. `motion.md`: "the film's last line at least 2 s".

**Ours.** `retime` below the narration is refused (`shorter-than-narration`) because
`AudioTrack` had no out-point. With F1's `outMs` it has one. The film ends on the last
word's last frame, so `last_line_short` fires on 7 of 8.

**Slice.**
1. `EditOp` gains `{ op: "trim", shot, seconds }`. `Edits.shots[id].trimSeconds`. The fold:
   `durationMs = seconds × 1000`; the narration track gets `outMs = durationMs` (relative
   to the clip); cues past `outMs` are dropped (the loop's `limit` already does this).
   `retime` keeps its floor, so no existing node changes meaning (plan 02 §3.4).
2. `ShotFacts` gains `words: { text, startMs, endMs }[]` (relative to the shot; `cues`
   stays derived from it). `checkOp` refuses a trim that lands inside a word with code
   `inside-a-word` and names the two nearest clean points: *"4.0 s falls inside
   'twenty-three'; 3.8 s or 4.3 s are clean"*. The `shorter-than-narration` message gains
   *"say 'trim shot N to Xs' to cut the narration there"*.
3. **The tail.** The last beat's shot gets `+ TAIL_MS` (1 500; `film.md`'s hold before the
   end; `Direction.shots.tailMs` later). `groupIntoLines` gains `holdLastUntilMs` so the
   final line's display end is the segment end — used by the composition, the ASS builder
   and the check alike, so the three cannot disagree. `fixtures/demo/expected.json`
   `durationMs` 46 800 → 48 300 in the same commit.
4. `describeOp`: *"Trim shot 3 to 4.0 s (narration cut there)"*. `10-editing.md` loses the
   "Not front-trim" line and gains `trim`; `inMs` stays a field without a verb (§6).

**Sentences.** `trim shot 3 to 4 seconds` · `shot 3 trim to 4s` · `trim shot 3 by two
seconds` (resolved against the real duration before it becomes an op) · `hold the last
shot two seconds longer` → `retime` (exists; "hold"/"breathe" are synonyms for +1 s when no
number is given).

**First failing test.** `test/core/edits.test.ts`: *"`trim` below the floor folds to
`trimSeconds` and the narration track's `outMs` equals the shot's `durationMs`"*;
`test/shared/edit-check.test.ts`: *"a trim at 4.0 s inside a word is refused
`inside-a-word` naming 3.8 and 4.3"*; `test/stages/compose.test.ts`: *"the last shot runs
1 500 ms past its narration and `checkTimeline` has no `last_line_short`"*.

**Re-render cost.** compose + render.

### F3 — `motion.md` from a run · 1 h · no v2

**Theirs.** OpenMotion's `source/motion.md`: a title, prose, a fenced `motion-demo` JSON
block (id, duration, typed `params`, `presets`), a **stage table** (`0.00–2.00s | 协作编辑主张`),
the palette, the objects. HyperFrames' `timeline --json` lists every clip with
`absStart`/`absEnd`. Both exist so a film can be read without playing it.

**Ours.** The `shots` chat intent lists shots; `avs check-film` lists findings; nothing
writes a document.

**Why here, third.** The implementer is working unattended; a readable text of each
render's shots, seams, overlays and audio lanes is how every later slice is reviewed
without a player, and it is what `compare` (F10) diffs. One hour.

**Slice.** `src/cli/motion-command.ts`: `avs motion [--run <id>] [--out <path>]` writes
`runs/<id>/motion.md`: front matter (`run`, `topic`, `canvas`, `fps`, `duration`,
`profile`, `renderer`); a fenced ```` ```motion-film ```` JSON block (our name, their
shape: `{ id, duration, canvas, shots: [{ id, start, end, image, move: { pxPerSecond,
from, to }, seam, text: [...] }], audio: [...], thresholds }`); the stage table
(`start–end | shot | seam | beat text | overlay`); the audio lanes (narration per shot,
bed); the film check's lines appended. Pure function `renderMotionMd(timeline, findings,
meta)` in `src/shared/motion-md.ts`; the `shots` chat card renders the same table.
**Export only** — never parsed back (plan 02 §2.2).

**First failing test.** `test/shared/motion-md.test.ts`: *"the demo timeline renders a
table with 8 rows whose start/end columns abut, and the `motion-film` block parses as JSON
with `shots.length === 8`"*.

### F4 — Reveal inside the shot, and the opening title · 4 h · **IR v1.5 `Shot.text[]`**

**Theirs.** `film.md`: "Everything on screen in the first quarter of a scene, then frozen,
reads as a slideshow. Reveal each piece when the voiceover names it, across the back half
of the scene." `types/explainer.md`: "Labels sit on the part they name and appear with
it." `motion.md` titles: per word `blur(6px)` → 0 and opacity 0 → 1 in 0.13 s, 0.067 s
apart, no translate; a landed title is dead still; hold 0.5 s + 0.3 s a word; title size
4–9 % of frame height, quiet lines 2.5–4 %; one accent word, rationed. Their `kinetic-type`
example is exactly this. `sound.md`: "text lands on the word that says it"; a move that
must land on a hit starts 40–190 ms early.

**Ours.** We have the cue points — Whisper's word timings per beat — and nothing to land on
them. `shot_overlong` on 6 of 8 says why it matters; `nothing_new` is `info` until an event
can exist inside a shot.

**Slice.**
1. `src/core/timeline.ts`: `TextOverlay = { id, text (1–80), role: "title" | "label" |
   "lowerThird", startMs (relative to the shot), durationMs, entrance: "wordsBlurIn" |
   "blurIn" | "fade" | "none", anchor: "center" | "lowerLeft" | "lowerRight" | "upperLeft",
   accentWord?: int }`, defaults by role; `Shot.text: z.array(TextOverlay).max(3).default([])`;
   refine: inside the shot, ids unique. Claimed in SCHEMAS.md.
2. `src/stages/compose/reveal.ts` (new): the **deterministic pick**. For a shot longer
   than `REVEAL_MIN_MS` (6 000): candidates from the beat text are a four-digit year, a
   number with its unit, or a capitalised run of 1–3 words that is not the sentence's first
   word (`grounding.ts` already extracts proper nouns — reuse it); keep the one whose cue
   lies in the **back half** of the shot; land it at the cue's `startMs − 80 ms`; hold
   `max(500 + 300 × words, until shot end − 300)`; one per shot; never a phrase already used
   by an earlier overlay. Role `label`, anchor `lowerLeft`, entrance `blurIn`. Off with
   `reveal off` (video-level) or `shot 4 no label`.
3. **The opening title:** `request.topic` as a `title` on shot 1 at 400 ms, hold
   `max(1 800, 500 + 300 × words)`, exit 300 ms before the first caption line if they would
   collide, else before the shot ends; `wordsBlurIn`; no accent by default.
4. `src/shared/composition/text.ts` (new): one `.clip` per overlay on lane 3 with words as
   `<b>` spans; title at 7 % of height, label at 3.2 % (never under 28 px at 1080 —
   `text_below_floor`); inside the 80 % title-safe box; `text-shadow` as the captions use;
   entrances on the paused timeline; **dead still after landing** (a `set`, never a `to`);
   exit blur-out 0.18 s word by word.
5. ffmpeg: `buildAss()` gains `Title` and `Label` styles with `\an` alignment and
   `\fad(130,180)`; overlays burn beside the captions. Plain, present, honest.
6. Ops: `{ op: "title", shot, text, accentWord? }`, `{ op: "label", shot, text, atMs |
   atWord }`, `{ op: "label", shot, off: true }`. A `label` op replaces the auto pick for
   that shot (`edits.shots[id].text`). Overlay ids `shot-0003-t1` are stable under re-fold.
7. Film check: `nothing_new` becomes real (events = shot starts + overlay starts; a gap over
   4 000 ms is P2); `title_moves_after_landing` is true by construction and pinned on the
   golden HTML; `text_below_floor` over the HTML. `shot_overlong`'s message says when a
   reveal is inside the shot.
8. `browser/hyperframes` → 1.4.0, `ffmpeg/kenburns` → 1.4.0.

**Sentences.** `title "Everest, 1924" on shot 1` · `shot 4 label "Mallory, 37" at 3s` ·
`shot 4 label "Mallory" on "thirty-seven"` (on the word) · `shot 4 no label` ·
`reveal off`.

**First failing test.** `test/stages/compose-reveal.test.ts`: *"a 9 s beat 'George Mallory
was thirty-seven, and had already failed on this mountain twice.' with its words yields one
`label` 'thirty-seven' starting 80 ms before that cue, in the back half, held ≥ 1 400 ms;
a 4 s beat yields none"*; `test/shared/composition-text.test.ts`: *"the golden HTML has a
`.clip` per overlay on lane 3, its words tweened 0.067 s apart with `filter: blur`, and no
tween on the overlay after its entrance window"*; `test/shared/film-check.test.ts`:
*"a 9 s shot with an overlay at 5 s has no `nothing_new`; without it, one at 4 000"*;
`test/shared/ass.test.ts`: *"an overlay becomes a `Dialogue` line in style `Label` with
`\an1`"*. Plus a row in `docs/experiments.md`: run the picker over the last eight films'
beats and list the picks for a person to read in the morning.

**Risk.** The heuristic picks a dull label. Mitigations: proper noun / year / figure only,
≤ 4 words, back half only, one per shot, `reveal off`, and the morning list.

**Re-render cost.** compose + render.

### F5 — Replace one image · 2.5 h · no v2

**Theirs.** HyperFrames' `data-var-src` swaps media without touching the composition;
OpenMotion's `params` swap text and colour per preset. Plan 03 §5.1 sketched `reprompt`.

**Ours.** An image is a unit whose input is `{ prompt, width, height }` from the beats
artifact; nothing lets one beat's input change without changing the beat.

**Why.** The most common human complaint on a real film is a wrong picture, and today the
answer is "delete the scene". `pipeline/run.ts` already recomputes exactly the units whose
identity changed, so this is the cheap kind of edit: one FLUX image (~30 s load + ~24 s)
plus compose and render; the other thirteen are reused — the test asserts that.

**Slice.**
1. Ops: `{ op: "reprompt", shot, prompt }` (quoted, ≤ 300 chars), `{ op: "reseed", shot }`
   (counts; each one is a new seed), `{ op: "picture", shot, asset }` (an attached image).
   `Edits.shots[id].{ prompt?, reseed?: int, imageAsset? }`.
2. `image.plan()` reads `ctx.request.edits.shots[shot-id]` (the request already reaches
   every stage): `prompt` overrides the unit's prompt; `reseed` adds `1000 × n` to the
   unit's seed. `picture` is folded in **compose** only: `assets[imageAsset] = <upload
   path>` and the shot's `assetId` swaps — no image unit touched, compose + render only.
3. `hybrid/photo-or-generate`: a unit with an overridden prompt is routed to the generator
   (the person asked for a new picture, not a match). One line; its test.
4. `checkOp`: `picture` must name a file the thread attached (api-level, `uploads`);
   `reprompt` length. `describeOp`: *"Shot 4 regenerated: 'a storm over the ridge'"*.
   The staged card says the cost: *"one image (~1 min) + re-encode"* — honest, as
   `10-editing.md` already insists.

**Sentences.** `shot 4 image: "a storm over the north-east ridge"` · `regenerate shot 4` /
`another image for shot 4` · `shot 4 use the attached image` · `use ridge.jpg for shot 4`.

**First failing test.** `test/stages/compose-edits.test.ts` (mock profile, like the existing
file): *"a `reprompt` on shot 4 changes exactly one image unit's `inputHash`; the other
seven image artifacts and every TTS/STT artifact are reused"*; *"a `picture` op changes no
image unit and the shot's `assetId` points at the attached file"*;
`test/providers/hybrid-photo-or-generate.test.ts`: *"an overridden prompt goes to the
generator even when a photo would match"*.

**Re-render cost.** `reprompt`/`reseed`: one image + compose + render. `picture`: compose +
render.

### F6 — Seams with a cause · 2.5 h · **IR v1.5 `Shot.transitionIn`**

**Theirs.** `motion.md`: "Use 3–5 kinds in a film, each caused by something on screen; at
most a third of the seams are hard cuts"; the measured table — **blur swap** (out: opacity
→ 0 with ~8 px blur in 0.13–0.2 s; in: blur → 0 in 0.13 s), **dip cut** (the outgoing frame
darkens ~40 % for 3 frames before a hard cut), colour flood, whip, iris, morph. Plan 03 §2
already narrowed the right vocabulary for stills to three kinds with a cause.

**Ours.** One kind, the blur swap, decided in `motion.ts` for every seam; the IR has no word
for a seam, so a person cannot choose one and the check cannot see one.

**Slice.**
1. `Transition = { kind: "cut" | "blurSwap" | "dip" | "crossfade", durationMs 80–1 500 }`;
   `Shot.transitionIn: Transition.default({ kind: "blurSwap", durationMs: 180 })`; the first
   shot `cut`. The default equals today's browser behaviour, so the golden HTML for the
   demo is unchanged under the default (that is the compatibility test).
2. `src/stages/compose/seams.ts` (new): the cause rule, from what a documentary of stills
   can actually know — the sentence: a seam after a sentence ending in `,`/`;`/`—` (a
   continuing thought) → `crossfade` 600 ms; after a full stop → `blurSwap` 180 ms; every
   third full-stop seam → `dip` (3 frames at 40 % darken, then the cut) so hard cuts are at
   most a third; the seam into the last shot → `crossfade` 800 ms (the ending rhymes with
   the opening, `types/music.md`). Deterministic, seeded nowhere, testable.
3. Browser: `motion.ts` reads `transitionIn` per seam; `dip` is a `#dip` black div set to
   0.4 for the three frames before the cut and cleared at it; `crossfade` is the incoming
   `autoAlpha 0 → 1` over `durationMs` with the outgoing held. (Our page has no runtime;
   visibility is wholly on the timeline, so overlaps are free.)
4. ffmpeg: renders every seam as a cut, `ctx.report`s *"n seams rendered as cuts — dip,
   crossfade and blur swap need browser/hyperframes"*, and `RenderOut` gains
   `seamsFlattened`. Reported, never silent.
5. Op: `{ op: "seam", shot, kind }`. Check: `monotone_seams` becomes real — fewer than
   `min(3, seams)` distinct kinds, or more than a third cuts, is P2.
6. `browser/hyperframes` → 1.5.0, `ffmpeg/kenburns` → 1.5.0.

**Sentences.** `crossfade into shot 4` · `cut to shot 4` · `dip before shot 4` · `blur into
shot 4`.

**First failing test.** `test/stages/compose-seams.test.ts`: *"eight beats whose texts end
`. . , . . . , .` yield seams blurSwap, blurSwap, crossfade, dip, blurSwap, blurSwap,
crossfade, crossfade(800) and at most a third are cuts"*; `test/providers/
browser-transition.test.ts`: *"at a dip's third-from-last frame the outgoing image's mean
luma is ~60 % of its held value; at a crossfade's midpoint both images are at ~50 %
opacity"*; `test/shared/ffmpeg.test.ts`: *"a timeline with a dip renders and reports
`seamsFlattened: 1`"*.

**Re-render cost.** compose + render.

### F7 — Split, merge, reorder · 2.5 h · no v2

**Theirs.** Studio's `Split` (`split-undo-rows.mjs`: one clip becomes two with stable ids,
undoable), drag-to-move (`timeline-trim-snap.mjs`), "Reorder layers". `motion.md`: "hard
cuts belong inside a scene (punch-ins)".

**Ours.** Shots are placed by narration (`10-editing.md`: "Not `move`"), and that stays
true — `move to a time` is not offered (§6). What *is* meaningful for narrated stills:

- **split** one shot at a time: both halves show the same image over one continuous
  narration; the second half is a **punch-in** (a tighter rect at a seeded corner, with its
  own small move from `paceFor`, so `dead_stretch` cannot fire) — a legitimate hard cut
  inside a scene, and a second fix for `shot_overlong`. `Edits.shots[id].splitAtMs`; ids
  `shot-0003` and `shot-0003b`; `checkOp` refuses a split inside a word (reuses F2's
  guard) or within 1 500 ms of either end.
- **merge** shot n with n+1: beat n+1 contributes its narration and cues but no picture;
  shot n's duration grows. The counterpart of `cut`, for "lose the picture, keep the
  words". `Edits.shots[id].mergeNext: true`.
- **reorder**: `move shot 5 before shot 2` → the full permutation computed at parse time
  against `ShotFacts` → `Edits.video.order: string[]` (absolute, canonical). It reorders
  the story's sentences, which the sentence says it does.

`describeOp(op, shots)` gains the shot list so numbers are by position (today `shotNumber`
derives from the id, which was already wrong after a `cut`).

**Sentences.** `split shot 3 at 6 seconds` · `split shot 3 in half` · `merge shots 3 and
4` · `move shot 5 before shot 2` · `swap shots 2 and 3`.

**First failing test.** `test/stages/compose-edits.test.ts`: *"a split at 6 s yields two
abutting shots over one narration track, the second a tighter rect of the same asset;
cues are unchanged"*; *"merge 3+4 yields 7 shots, 8 narration tracks, 117 cues and the
same total duration"*; *"`order` reorders shots, narration and cues together and the
cursor still abuts"*.

**Re-render cost.** compose + render.

### F8 — Reframe, and `motion auto` · 1.5 h · no v2

**Theirs.** `motion.md`: "Punch-in, zoom, pan, Ken Burns, reframe: tween `scale` and
`x`/`y` on a wrapper"; Studio's "Crop". **Ours.** Five presets (`zoomIn`, `zoomOut`,
`panLeft`, `panRight`, `still`); a person cannot say "start wider" or "look at the left".

**Slice.** `motion` keeps `preset` and gains optional `start: Anchor`, `end: Anchor` where
`Anchor = { zoom: "wide" | "tight", at: "centre" | "left" | "right" | "top" | "bottom" |
"topLeft" | … }`; the fold computes the pair from anchors (inside `KenBurnsRect`'s own
refinement by construction). `motion auto` recomputes the pair from `paceFor(durationMs)`
— the mechanical fix the check names for `move_imperceptible`; the `check` card's "fix"
button stages it (plan 03 D3's first fix, without the loop).

**Sentences.** `shot 4 start wide, end on the left` · `shot 4 look at the top right` ·
`shot 4 motion auto`.

**First failing test.** `test/core/edits.test.ts`: *"`start wide, end tight at the left`
folds to a pair whose `to` has `x: 0` and `w: 0.84`"*; `test/shared/film-check.test.ts`:
*"after `motion auto` a 14 s shot's pxPerSecond is ≥ 20"*.

### F9 — Contact sheet and cut strips from the MP4 · 2 h · no v2

**Theirs.** `review.md` §1: `snapshot --review` writes three sheets — each scene just after
it starts and at its middle; a strip across every cut (−0.2 s to +0.2 s); the beat frames
at phone width (360 px). "Trust the numbers over your eye; a 0.6 s line looks fine on a
contact sheet."

**Ours.** `/frames` shows the generated images; nothing shows the *rendered* film.

**Slice.** `avs sheet [--run <id>]` in `src/cli/sheet-command.ts` over the rendered MP4
with ffmpeg only (`select` + `tile`; no browser, so it works for either renderer and shows
the actual file): `sheet-beats.png` (each shot at start + 300 ms and its middle),
`sheet-cuts.png` (five frames −200…+200 ms around every seam), `sheet-phone.png` (the beat
frames at 360 px wide). Written to `runs/<id>/`. A `sheet` chat intent (`show me the
sheet`, `contact sheet`) and a card; the `check` card links the sheets. These are the
frames the review stage (plan 03 D4) will read.

**First failing test.** `test/cli/sheet.test.ts` (ffmpeg skip pattern): *"a 4 s two-shot
mock render yields a beats sheet with 4 tiles, a cuts sheet with 5, and the phone sheet is
360 px wide"*; the pure `sheetTimes(timeline)` is tested without ffmpeg.

### F10 — `avs compare <a> <b>` · 1.5 h · no v2

Owed in `06-build-order.md`; specified in plan 03 §5.3. Now that findings and `motion.md`
exist it has something to diff: counts per rule with the delta; per shot: duration, move
px/s, seam, overlay, image artifact reused or changed; the edit ops between the two nodes;
`diff-prompts` inline when the instruction hash differs. `CompareReport` claimed. Short
form in the chat when a render follows an edit: *"3 P1 → 1 · trimmed shot 4 · 12 units
reused"*.

**First failing test.** `test/cli/compare.test.ts`: *"two mock runs differing by one
`trim` print a per-rule delta with `last_line_short 1 → 0` and list the one op"*.

### F11 — A read-only timeline strip, and `redo` · 2 h · no v2

See §4.2 for the argument. `ui/src/components/timeline-strip.tsx`: shots as blocks
proportional to duration with their image, seam marks by kind, overlay ticks, the bed and
narration lanes, findings pinned at `atMs`; clicking a shot prefills the composer with
`shot N ` and clicking a finding seeks the rendered `<video>` to `atMs`. No drag. Reads
`GET /runs/:id/timeline` (exists) and `/check`. Plus the missing `redo` intent: `redo` →
`childrenOf(head)`; one child moves forward, several asks which (the branch points are
already computed).

**First failing test.** `ui/src/components/__tests__/timeline-strip.test.tsx`: *"eight shots
render eight blocks whose widths sum to the track and a P1 pin sits at 36 % for a finding
at 17.4 s of 48.3"*; `test/shared/intent.test.ts`: *"`redo` with a run is `redo`"*.

### F12 — The vertical safe zone · 1 h · no v2

`types/vertical.md`: on 1080×1920 everything readable sits 288–1 248 px down and 120–888 px
across; captions' bottom edge at least 672 px from the bottom (`captions.md`); type ×1.35.
Ours puts captions at `height × 0.11` = 211 px from the bottom on portrait — under the
platform's UI. **Slice.** `caption-lines`/composition read the canvas aspect: portrait →
caption bottom at 672 px, title size ×1.35, overlays inside the band; ASS `marginV` the
same; a `outside_safe_zone` rule over the HTML (P1) for portrait canvases.

**First failing test.** `test/shared/composition.test.ts`: *"on 1080×1920 the caption host's
padding-bottom is 672 px and on 1920×1080 it is 119 px"*.

### T3 — Proof that our renderer can seek an OpenMotion demo · 1.5 h · optional, last

Measured in §5: their demos expose `window.renderAt(t)` over a canvas. A `FrameSource`
variant that calls `renderAt(frame/fps)` instead of `__timelines.main.time()` is ~20
lines in `browser-page.ts`, and one test renders two seconds of one demo (read from the
reference checkout, skipped when absent) and asserts frame 15 twice is byte-identical. It
proves the seam and makes the statement in §5 true in code. It ships no template, vendors
nothing and has no second consumer yet — so it is last, and only if F1–F8 are green.

### V2 — IR v2 proper · 2 days · deliberate, not tonight

Plan 02 B2 as designed, plus the `upgrade(v1.5)` mapping from §2. Start it only if
F1–F6 are green **and it is before 03:00**; otherwise write the morning handover (§8)
and stop. A half-built IR union at dawn is worse than none.

---

## 4. Editing: the verbs in one table, and the two questions

### 4.1 The verbs

"Needs v2" is the IR question; "cheap path" means a new `EditOp` + a parser line + a fold
case + a `checkOp` rule + a `describeOp` line, the recipe `ARCHITECTURE.md` §6 already
gives. Re-render cost is what a person waits for; a verb that costs one unit is worth more
than one that re-renders the world.

| Verb | Needs v2? | Cheap path? | The sentence | Re-render cost | Item |
|---|---|---|---|---|---|
| trim | no — `AudioTrack.outMs` (v1.5) | yes: `trim` | `trim shot 3 to 4s` | compose + render | F2 |
| split | no | yes: `splitAtMs` | `split shot 3 at 6s` | compose + render | F7 |
| merge | no | yes: `mergeNext` | `merge shots 3 and 4` | compose + render | F7 |
| reorder | no | yes: `video.order` | `move shot 5 before shot 2` | compose + render | F7 |
| move to a time | — | **not offered**: shots are placed by narration; the sentence has no meaning here | — | — | §6 |
| replace image (new prompt) | no | yes: `reprompt`, `image.plan` reads edits | `shot 4 image: "…"` | **one image** + compose + render | F5 |
| replace image (attached) | no | yes: `picture`, folded in compose | `shot 4 use the attached image` | compose + render | F5 |
| regenerate (new seed) | no | yes: `reseed` | `regenerate shot 4` | one image + compose + render | F5 |
| insert a held frame / a breath | no | exists: `retime` (+1 s when no number) | `let shot 4 breathe`, `hold the last shot 2s longer` | compose + render | F2 |
| insert a title card (its own shot) | **yes** (a shot with a ground and no image) | — | — | — | §6 |
| title over a shot | no — `Shot.text` (v1.5) | yes: `title` | `title "Everest, 1924" on shot 1` | compose + render | F4 |
| label / lower third on a word | no — `Shot.text` (v1.5) | yes: `label` | `shot 4 label "Mallory, 37" on "thirty-seven"` | compose + render | F4 |
| transition per seam | no — `Shot.transitionIn` (v1.5) | yes: `seam` | `crossfade into shot 4` | compose + render (browser honours; ffmpeg reports) | F6 |
| reframe | no | yes: `motion` gains anchors | `shot 4 start wide, end on the left` | compose + render | F8 |
| speed of a beat (TTS rate) | no | yes, the F5 pattern on `tts.plan` | `shot 4 slower` | TTS + STT for one beat + compose + render | §6, after F5 |
| music in / out | no — `AudioTrack` fields (v1.5) | yes: `music` (video-level) | `add music`, `no music` | compose + render | F1 |
| music level | no | yes: `music` | `music quieter` | compose + render | F1 |
| replace the bed | no | yes: `music <attached>` | `use the attached track as the bed` | compose + render | F1 |
| duck under the voice | no | static −17 dB tonight; sidechain later | — | — | §6 |
| caption text | — | exists | `in shot 2 change "a" to "b"` | compose + render | — |
| undo / redo | — | exists / F11 | `undo`, `redo` | cache hit when rendered before | F11 |

Rules every new verb obeys, taken from the ones that already hold: an op is a validated
value, never a mutation of the Timeline; it targets a **stable id** (shot ids are beat-
derived and survive cuts; overlay ids are `shot-NNNN-tK`; caption ops carry `was`) so a
stale op costs its own effect, not the run; durations are absolute by the time they are
ops; a verb the IR cannot honour is refused when typed, with a code, not when it renders;
and `foldLog` stays canonical so a state reached twice is one compose `inputHash`.

### 4.2 A timeline UI, or not

Their Studio is a visual editor because their film is a hand-authored composition: the
file is the truth and a drag edits the file. Ours is the opposite by decision: the
**Timeline is derived**, the **edit DAG is the truth**, and the chat is the one input. A
drag-to-trim editor would be a second, lossy input path — every drag must become a typed
op anyway (an edge drag is `trim` or `retime`; a block drag is `order`), and once it does,
the only thing the drag added was a way to type an imprecise number. It contradicts the
product and duplicates the verb layer.

What a timeline *shows* is a different matter. Today the person has a chat and a video;
nothing shows what the words did or where a finding sits. The right thing is a **read-only
strip** (F11): a map of the film and of the vocabulary — shots you can click to address,
findings pinned where they are, the rendered video seeking to them. Smallest honest
version: one component, no drag, no state of its own, fed by the two routes that exist.
If a person later wants to drag, the strip is where that would live, and it would still
emit ops.

### 4.3 Variables as an editable surface

HyperFrames marks copy and media in the HTML (`data-var-text`, `data-var-src`,
`var(--id)`) because the HTML is what persists and what Studio edits. Our composition is
**generated from the Timeline on every render and discarded** (`runs/<id>/composition-*`,
scratch by design); marking variables in it would mark a file nobody keeps. The
equivalent surface is the Timeline itself, and the DAG is already the better answer: every
copy string and media reference in it is a typed value with a stable id, and changing one
is an op with a `was` guard, a hash and an undo. Nothing about how `compose` emits should
change for this.

Two of their lessons do transfer, and both are rules rather than code: **stable ids on
everything editable** (overlay ids `shot-NNNN-tK`, the bed `bed`, seam kinds on the shot
they enter — §4.1's rule), and **one kind per lane** in the composition
(`data-track-index`: 1 shots, 2 captions, 3 overlays, the look untimed) so a future
inspector reads the page the way their Studio reads theirs. A `data-var-*` export would
matter only if someone opened our scratch HTML in their Studio, which is not a goal.

---

## 5. OpenMotion's templates: what they are, measured, and what we take

### 5.1 The facts

`~/Desktop/openmotion-reference/library/templates/catalog/`: 287 `motion-<uuid>/`
directories, 536 `source/demos/*.html`. Counted over all 536 demo files:

| Mechanism | Files |
|---|---|
| `<canvas>` drawn by script | **536 / 536** |
| `bridge.js` exposing `window.renderAt(t)` and `window.motionDemo = { duration, renderAt, setParams }` | 286 / 287 templates |
| GSAP, `window.__timelines`, `paused: true`, CSS `@keyframes`/`animation:` | 0 |
| `requestAnimationFrame`, `setTimeout`, `Date.now`/`performance.now`, `Math.random` | 0 (the only RAF is the standalone play bar, inert under a parent) |
| network URLs in a demo | 4 |
| `data-start=` | 250 (body attributes for a `clip` mode: `data-start`/`data-end` select a window of the same `renderAt`) |
| `verification.render` in `template.json` | `not_run` — **287 / 287** |
| `conversionStatus` | `pending` — **287 / 287** |

So, to the coordinator's first question: **yes, they can be driven by our renderer.** A
demo is a pure `renderAt(seconds)` over a 1000×600 canvas with a seeded `rand(i)` — the
HyperFrames contract's rule 9 ("`renderAt(t)` derives state from `t` alone") in the
letter. The adapter is one `FrameSource` variant (T3).

And what driving them produces: a **schematic re-creation** of someone else's product
launch film (Notion, GitHub, Perplexity…) drawn in canvas primitives — panels, chips,
cursors, text rows — with Chinese stage labels, `Arial`/`Georgia` from the host machine, a
5:3 canvas letterboxed into 16:9, two params (`title`, `accent`) and the brand's palette.
`manifest.json` says it itself: `"purpose": "style-guidance"`, `"visibilityProvenance":
"inferred object-plan intervals, not measured alpha"`. OpenMotion's own README: *"Existing
reference entries do not become executable templates simply by appearing in the
catalog"*; the four Studio-editable templates are separate; the catalogue is what their
`openmotion-recreate` agent **reads** as a brief. "The way OpenMotion uses the 287" is: an
agent reads `motion.md` and reconstructs. There is no runtime that mounts them, in their
product or in ours.

**For a narrated documentary of stills, there is nothing in the 287 to use as content.**
That is the sentence to keep in the plan rather than a hope.

### 5.2 What we adopt regardless: the format and three ideas

1. **A parameterised recipe with typed params and presets** — the same idea as
   HyperFrames' `data-var-*` and `data-composition-variables`. Our equivalent is designed
   below (§5.3) and **scheduled after v2** (T2), because tonight its only consumer would be
   the text-overlay entrances, which are an enum in code until a second kind exists.
2. **The stage table** (`0.00–2.00s | what happens`) and the `motion-demo` fenced JSON —
   adopted now as the shape of our **export** (F3), under our own block name `motion-film`.
3. **`renderAt(t)` over a canvas as a composition kind** — a second way to be deterministic
   beside a paused GSAP timeline, and the natural home for our own future canvas blocks (a
   count-up figure, a map move). Proved in T3; built as a kind when a second consumer
   exists.

Also taken, as numbers: nothing — their timings are inferred from reference videos
("Representative-frame review; approximate boundaries"), not measured, and HyperFrames'
`motion.md` has the measured ones we already use.

### 5.3 Our template format (T2, after v2)

A **style** (plan 03's `Direction`, loaded from `styles/<id>.yaml`) is the film's numbers:
look, motion, captions, sound, applied to every shot. A **template** is a *scene recipe*:
one named, parameterised piece of motion that a shot or an overlay mounts. They are not
the same thing wearing two names — a style has no `renderAt`, a template has no `grainPct`
— but a template's params may reference a style's values (`var(--accent)`), exactly as
HyperFrames points a registry item's colour variables at the root's. Tonight's
entrances (`wordsBlurIn`, `blurIn`, `fade`) and seam kinds are **templates with no params
yet**, as an enum; when a second parameterised kind exists, they move into this format.

```
templates/<id>/
  template.md          front matter + prose + fenced blocks (below)
  render.html          OUR contract: a <template> with a .clip root, a function
                       mount(tl, host, params, startS, durationS) that adds tweens to the
                       PAUSED timeline it is given, or a canvas with renderAt(t, params)
  preview.png          optional
```

```markdown
---
id: label-blur-in
kind: overlay | seam | caption-style | block
title: Label, blur in
roles: [label, lowerThird]
canvas: any | 16:9 | 9:16
duration: { min: 0.8, max: 6 }
---
One line blurs in 6 px → 0 over 0.13 s, holds dead still, blurs out word by word.

```template-params
[
  { "key": "text",   "type": "text",   "label": "Text",   "maxLength": 80 },
  { "key": "accent", "type": "color",  "label": "Accent", "default": "var(--accent)" },
  { "key": "size",   "type": "number", "label": "Size %", "min": 2.5, "max": 9, "default": 3.2 }
]
```

```template-presets
[ { "label": "quiet", "values": { "size": 2.8 } }, { "label": "hero", "values": { "size": 7 } } ]
```
```

- **Typing and validation:** `TemplateParam = z.discriminatedUnion("type", [text{maxLength},
  number{min,max,step,unit}, color, boolean, enum{options}])`; `Template = { id, kind, title,
  roles, canvas, duration, params, presets }` parsed from the front matter and the fenced
  blocks (`src/core/template.ts`; claimed). `templates:check` (a gate): every file parses,
  every preset value satisfies its param, `render.html` passes `contractProblems()`, a
  2 s seek of it is byte-stable twice, and every `data-var-*`/`params.key` it reads is
  declared.
- **Applied to a Timeline:** an overlay or a seam names a template by id and carries
  `params` (`TextOverlay.template?: { id, params }`); the composition builder mounts
  `render.html` with the values; the ffmpeg path renders the role's plain form and reports
  the template as unrendered. The **id and the resolved param values** are in the Timeline,
  so they reach compose's unit input and therefore `artifactId`; the template file's hash
  is in the builder's version-bearing surface (`browser/hyperframes` `meta.version` bumps
  when `templates/` changes — or, better, the builder hashes the files it mounts into a
  note so a changed template invalidates renders; decide at T2).
- **From the chat, one sentence:** `shot 4 label "Mallory" as hero` (a preset name after
  `as`), `title "…" on shot 1 as kinetic`; `templates` lists them. The direction agent
  (plan 03 §7.1) may choose one per role for an animated run.

### 5.4 Import — possible, and not worth a catalogue

If a demo is adopted it is adopted as a **canvas block**: the importer copies `common.js`,
`scene.js`, `data.js` and the demo HTML into `templates/<id>/render.html`, drops `bridge.js`
(our frame source calls `renderAt` directly), rewrites nothing about time (their clock is
already ours), **refuses** any file with a network URL, a `Date`/RAF/timer, or an asset
under `source/assets/` (reference frames, §5.5), and maps `motion.md`'s `params` to
`template-params` verbatim. We would know it imported correctly by the `templates:check`
seek-twice test and a rendered frame against their `preview.html` at the same `t`. This
is designed, not scheduled: the content is not ours to ship and not useful to this genre.
If a person ever drops one in by hand, the check tells them whether it works.

### 5.5 Licensing and weight, plainly

The clone stays a **read-only reference on this machine**. We may take: the format
(`motion.md`'s structure, the params/presets JSON shape, the manifest's ideas), the
`renderAt(t)` protocol, the seeded `rand` idea, and any number we re-measure ourselves. We
may not take: the `source/assets/reference-*.webp` frames (captured from brand videos),
the remote source videos and CMS covers (`r.open-design.ai/...`), brand names and palettes
as our defaults, or any demo as shipped content — the repo licence does not relicense the
footage or the brands (their own `TEMPLATE.md` and `README` say so). The `presenter-tech`
package has its own `LICENSE` and `NOTICE.md`; if ever used, those travel with it.

### 5.6 Export — F3

`motion.md` written from a run (§3, F3) is the catalogue's format pointed the other way:
our shots, timings, seams, overlays, audio lanes, the thresholds in force, and the film
check, as one readable file. It is the morning's review document and `compare`'s input.

---

## 6. Dropped, with reasons

| Dropped | Why |
|---|---|
| **A local registry / catalogue directory** (HyperFrames' `registry/`, 210 blocks) | One consumer (nothing mounts a block). Our presets are enum names the IR references; a directory of HTML is ceremony at our size until two parameterised kinds exist (T2). ADR 0011. |
| **Running OpenMotion's 287 templates as content** | §5: schematic brand re-creations, 5:3, Chinese labels, rights-encumbered, `render: not_run` 287/287. We adopt the format and prove the seam (T3). |
| **IR v2 tonight** | Two days; v1.5 carries every item here; v2 after, deliberately (§2, V2). |
| **A title card as its own shot; a second image composited; lower thirds with frames** | v2 elements. |
| **2.5D parallax** (plan 02 B6) | Needs a spike a person looks at; not unattended work. |
| **The direction agent; the vision review stage** (plan 03 D4/D5) | Need plan 01 A2's runtime and labelled evals a person judges; not tonight. |
| **A drag timeline editor** | §4.2: contradicts chat-first and duplicates the verb layer; the read-only strip instead. |
| **`move shot N to 12 s`** | Shots are placed by narration; the sentence has no meaning here. |
| **A front-trim verb** (`inMs`) | The field exists (F1) for the bed; a sentence for it ("start shot 3 at 1.5 s") cuts the beginning of a sentence off, which nobody has asked for. Later, cheaply, if asked. |
| **`pace` / TTS speed per beat** | The F5 pattern (`tts.plan` reads edits) makes it a 1 h item; after F5 proves the pattern, and after `avs doctor` says Kokoro's `speed` sounds acceptable. |
| **Sidechain ducking** | The measured default (0.14 ≈ −17 dB) is a static level; `sidechaincompress` is polish for a film that has a bed at all. |
| **BeginFrame capture; motion blur; shader transitions** | Their 4 500-line orchestrator's reasons to exist; our seek-and-screenshot is measured and adequate. |
| **Beat-grid cuts, cuts on the music** | No music-clock films in this genre; the voice is the clock (`sound.md` §2). |
| **A count-up number block** (`types/data.md`) | Nice, later, as the first canvas block under T2. |
| **`data-composition-variables` / `data-var-*` in our HTML** | §4.3. |
| **Studio, MCP tool surface, cloud render, project versions** (OpenMotion) | We have the manifest, the DAG and the run supervisor. |
| **A score out of ten** | Their rule and ours: a score finds nothing to fix. |

---

## 7. On agents that write and execute code

The user's note (while this was being written): *"if that agent has the power to reason,
it can also generate correct code and then execute it as a tool. So all agents can have a
tool and can do the work."*

Two readings, and both get an honest answer.

**Tonight, the agent that writes the code is the implementer working from this plan.**
That is exactly the user's picture — an agent reasons, generates code, runs it (`bun run
check`) — and it is how every slice above lands. The plan is its brief; the tests are its
tool; the pre-commit hook is its judge.

**In the product, at run time, a model that generates and executes arbitrary code is a
different thing, and the repo has already decided against it** (ADR 0013, ADR 0016, plan
01 §5 "Not tools, on purpose: shell, network, arbitrary files"; plan 03 §5: "the loop is
code; a model may *propose* a fix, never drive the loop"). The reasons are this machine's,
not taste: a render must be a pure function of its inputs (a hash), and code written at
render time is not an input anyone can hash or replay; the 11 GB budget cannot hold a
reasoning model beside FLUX or the browser; and the repo's own measurement is that a local
7B is 85 % usable on *structured output with four worked examples* and 15–30 % without
(`docs/experiments.md`) — the wrong odds for code that runs with filesystem access while
the person is asleep.

What *is* reasonable, and is the nearest thing to the user's idea: agents with **typed
tools** — the film check, `edit.check`, `edit.stage`, `run.request` (plan 01 §5) — that
propose ops a person reads before a render (A5, the editor agent), a direction agent that
proposes numbers (D5), and, later, a **composition-authoring agent** that writes a canvas
`renderAt(t)` block under the contract as an *artifact* — checked by `contractProblems()`,
the seek-twice test and `templates:check`, reviewed before it enters a run. That is
OpenMotion's `openmotion-recreate` pattern and HyperFrames' "the agent writes the HTML",
with our gates around it. It needs plan 01 A2's runtime and a model larger than the 7B,
so it is a candidate for the next planning round, not for tonight.

---

## 8. The night protocol

**Order.** F1 → F2 → F3 → F4 → F5 → F6 → F7 → F8 → F9 → F10 → F11 → F12 → T3 → V2 (only
under V2's condition). Top-down; do not reorder to chase a smaller item.

**Each slice:** the failing test first; `bun run check` green; one commit; the docs row
(`10-editing.md` vocabulary, `11-chat.md` sentences, `SCHEMAS.md` claims, `06-build-order`
"still owed" updated, `ARCHITECTURE.md` §3/§6 when a route or a verb is added); a
`docs/experiments.md` row when a number is introduced (the bed level, the reveal picks over
the last eight films, the seam distribution). Provider `meta.version` bumps whenever logic
changes. Generators for anything in `providers/` or `stages/` (none needed above; `compose`
gains files inside its own directory).

**Before any real render:** `ps -eo pid,command | grep "[s]rc/cli/index.ts run"`. The
night needs at most two real renders: one `avs redo compose --from-run <last real run>`
after F4 (so the morning has a film with a bed, a tail, overlays, and its `motion.md`,
`check-film` and sheets beside it), and the same after F6 if reached. Everything else is
the mock profile.

**Names to claim in `SCHEMAS.md`** (`reserved` when the slice starts): `TextOverlay`,
`Transition` (IR); `VideoEdits` (the `video` section of `Edits`), `Anchor` (F8);
`ShotFacts` gains `words` (no new name); `RenderOut.seamsFlattened` (no new name);
`MotionDoc` (F3), `SheetTimes` (F9), `CompareReport` (F10, already reserved by plan 03);
`Template`, `TemplateParam`, `TemplatePreset` (T2, reserve only).

**Stop rules.** A slice whose test is still red after two honest attempts is reverted, not
narrowed, and noted in the handover. Nothing in `src/core/` beyond `timeline.ts` and
`edits.ts`; nothing in `src/pipeline/`. If `compose/build.ts` crosses 200 lines, extract
`compose/cursor.ts` first (plan 02 B2 names it) with a test that the demo Timeline is
unchanged.

**The handover,** written to `docs/plans/04-features.md` under a new "Status" heading at
the end of the night: what landed with its commit, what was reverted and why, the
`check-film` before/after on the last real run, the reveal picks list, and the first item
left on the list.

**If everything else slips: F1, the music bed.** Three hours, no model, no browser change,
six of eight films stop being silent, and the IR fields it adds are the ones F2 needs next.
