# 10 — Editing a generated video

*Read this to change a video without regenerating it.*

A render takes minutes. Most of the time afterwards is spent wanting one shot longer,
one caption fixed, one image gone. Editing exists so that costs seconds instead of
another render — and so that trying something, disliking it, and going back costs
nothing at all.

---

## The shape

```
instruction  →  EditOp  →  node in a DAG  →  folded Edits  →  compose  →  video
  (English)    (typed)     (persisted)        (hashed)
```

Three rules hold the whole thing up.

**An edit is a typed value, never a mutation of the Timeline.** An LLM — when the
model half lands — reaches the IR only through `EditOp` and the compose fold, so a
confidently wrong model produces a *rejected op*, not a corrupt video. HyperFrames
Studio has its agent rewrite the composition's HTML directly; this is the deliberate
opposite.

**Edits are applied inside the fold, not to its output.** `compose/build.ts` walks one
cursor that keeps shots, narration offsets and caption cues aligned. Lengthening a
shot in the finished Timeline would leave its audio and every later cue where they
were, and the video would drift.

**History is append-only and content-addressed.** A node's id is `hash(parent, op)`, or `hash(run, op)` for a film's first,
exactly as `artifactId` works (ADR 0010). Nothing is ever deleted.

---

## The vocabulary

Narrowed to what the IR can express. Offering a verb it cannot honour is worse than
offering fewer.

| Verb | Example | What it changes |
|---|---|---|
| `retime` | `make shot 2 seven seconds` | shot duration; later shots, audio and cues shift |
| `cut` | `cut shot 4` | removes a shot with its narration and cues, closes the gap |
| `motion` | `shot 6 zoom in` | Ken Burns, from a fixed preset table |
| `level` | `shot 2 quieter` | that beat's `gainDb` |
| `animate` | `animate shot 3`, `don't animate shot 1` | image-to-video on that shot (`on: true`), or keep it a still (`on: false`), whatever the film's animate level (ADR 0027). The one op that makes something upstream of compose: that shot's clip, and no other. Refused in the chat where nothing can animate a still (ADR 0050) |
| `caption` | `in shot 2 change "forgot" to "lost"` | one cue, guarded by `was` |
| `title` | `{"op":"title","shot":"shot-0002","text":"Camp VI","as":"lower-third"}` | a block over that shot, carried by its retime or cut; `as` is `title-card`, `lower-third` or `quote` |
| `overlay` | `{"op":"overlay","block":"stat-counter","at":7.2,"seconds":3,"params":{"value":8600}}` | a block in film seconds, above every shot (ADR 0022) |

`title` and `overlay` are motion graphics: a block from `compositions/blocks/`, named
and filled with typed values (`avs tool find_block` lists them with their ranges). The
film becomes IR v2 and only `browser/hyperframes` draws it. `checkOp` refuses an
unknown block, an undeclared or out-of-range param (`param-out-of-range`), a length the
block cannot run for, an overlay past the end, and a block not drawn for the canvas.
Neither has a sentence form in the deterministic parser, and the local 7B is not
offered them yet; a host director or `propose_edit` stages them as JSON.

`overlay` refuses a block that follows a track (`no-track`): it has no clip to bind
to — use the clip op `effect` below.

**Not `move`** — shots are placed by narration, not freely positioned.
**Not front-trim** — `AudioTrack` has no in-point, so speech cannot be trimmed. A
`retime` shorter than its narration is refused rather than clipped.

### Footage: clip ops (plan 07 §4.4, S7)

A footage film (`--profile footage`) is edited with a second, closed vocabulary
(`src/core/clip-ops.ts`), and **code picks which**: a film whose base track is video goes
to the `cutter` pack, a narrated one to the `editor`. Targets are the stable ids
`read_timeline` lists — `clip-0001` (its number is the order the clips were supplied
in, so it survives a reorder), `clip-0001.1` after a split, `pip-1` for an overlay.

| Verb | Example | What it changes |
|---|---|---|
| `trim` | `cut the first 2 seconds of clip 1` | one edge, as a time in the clip's SOURCE; later clips ripple |
| `split` | `split clip 2 at 10 seconds` | one clip becomes two (`clip-0001`, `clip-0001.1`) |
| `move` | `put the drone shot first` | order; `after` is a clip id or `start`; a transition stays at its join |
| `delete` | `remove clip 2` | the clip (or overlay); the gap closes; overlays on it go too |
| `speed` | `play clip 2 in slow motion` | rate 0.25–4; kept sound plays at 1x only, so it is dropped |
| `place` | `show clip 3 in the top left of clip 2` | a silent video overlay in a named slot, over a clip, moving with it |
| `transition` | `crossfade into the beach clip` | the boundary into a clip; both play through it, picture and sound, so the film is that much shorter (ADR 0046); refused if it eats half the clip before |
| `lead` | `let me hear Pim's clip before we see it` | a clip's sound starts before its picture, or runs on into the next; 250 ms unless told; refused where the other clip is speaking |
| `audio` | `mute the beach clip` | keep or drop a clip's own sound, and its level; 0 dB is as loud as the other clips |
| `effect` | `{"op":"effect","clip":"clip-0001","block":"star-particles","fromMs":1500,"seconds":4,"params":{"count":150}}` | a reactive block on the clip, bound to its measured hands and matte (ADR 0025); changes no clip |
| `cut_words` | `cut the ums from the intro` | `fillers`, `silences` (> 0.7 s), the exact words, or a source range — never inside a word |

Every batch is applied to the film it was read against (`checkClipOps`), all or none,
then the **preserve-set gate** diffs before and after: if the instruction names clips
("clip 2", "the last clip", `clip-0001`), a change to any other clip is refused as
`collateral`; if it names none, a change outside the clips the ops target is. Refusals
carry stable codes (`overrun`, `inside-word`, `overlap`, `collateral`, …). The ops are
stored in the same edit graph; `foldLog` keeps them as an ordered `Edits.clips`, and
compose replays them on the clips as ingested, so an undo is still a cache hit. A render
of a run that already carries edits starts from those (`editsBefore`, `core/merge-edits.ts`):
without that, the second render of a chat undid the first one's edits.

The base track is a sequence, so a trim cannot overlap a neighbour by construction —
the overlap a clip op can cause is an overlay outliving its clip, which is refused.
`music` is asked for in words ("add tense background music", "make the music quieter", "remove the music")
and read without a model: one bed to the film's end, 6 dB lower wherever a clip's words are heard.
It is made by the footage profile's `music` chain: ACE-Step where it is installed, else a synthesised drone.
`scripts/check-music.sh <without> <with>` listens to two renders and checks it.

"Trim the dead air" is not an op either: it becomes `trim`s, worked out in code (`dead-time.ts`) from what
`ingest` measured. A spoken clip keeps 0.3 s each side of its words; one where nobody speaks loses only what
is both still and silent. The action after a line's last word counts as dead time, so it is done only on request.

Every clip is brought to one loudness before the mix, so there is no `match_loudness` op: `ingest`
measures it (`Measured.lufs`), and `clipGain` turns it to -14 LUFS, never up by more than 10 dB, so a
quiet room does not become a loud hiss. A level a person sets counts from there.

`effect` is for footage that has measurements: an older film's, or made-up ones (`--profile mock-track`);
nothing measures a real clip any more (ADR 0050). Its block
declares what it `follows`; compose binds the clip's `landmarks` to it after the clip
ops are folded and, for a `sandwich` block such as `star-particles`, draws it in three
layers — the stars behind the person, the person again through the clip's matte, the
stars in front. Tracks belong to the SOURCE clip, so `clip-0001.1` after a split reads
`clip-0001`'s on its own in-point. It is refused `overrun` when `fromMs + seconds`
runs past the clip, and `no-track` (`checkEffect`, in `propose_edit`) when the source
has no resolved landmarks or matte. A stale one (a later trim leaves its window
outside the clip) is dropped; one whose tracks were re-measured to nothing is drawn
without them and `track_unresolved` says so; `effect_over_face` and `matte_flicker` are
its other two rules.

Durations are **absolute**. `shot 2 = 7s` lands in one pass; "a bit longer" invites a
second guess and then a third. A relative instruction is resolved against the shot's
real duration *before* it becomes an op, so what reaches the pipeline is always
absolute.

---

## Deterministic first, model second

`shared/edit-parse.ts` handles anything naming a shot and a number or a quoted string
— with no model involved. It runs first; the LLM is asked only what is left.

Numbers and quoted text are where a 7B is weakest and a pattern is exact. The repo
already takes this stance in `shared/grounding.ts`, checking a model's claims
mechanically rather than trusting them; it applies at least as well before the model
as after.

An instruction the parser cannot handle comes back as `needsModel`. Not a guess.

---

## Branching

```
"make shot 2 nine seconds"
  ├── "cut shot 4"      →  7 shots, 45800 ms
  └── "shot 4 zoom in"  →  8 shots, 51000 ms
```

Two different ops from one parent are simply two children. Undo moves where you are
standing; the branch you left stays reachable, so redo is "move to a child" and
branching costs nothing extra.

**Stepping back to a state you have rendered is a cache hit.** `foldLog` is canonical,
so two routes to the same state produce the same document, the same compose
`inputHash`, and the same artifacts. Undo is free for exactly the reason resume is.

---

## The routes

```
GET  /api/runs/:id/timeline      the Timeline, the shot facts, the stored edits
POST /api/runs/:id/edits         an instruction → a typed op, committed as a node
GET  /api/runs/:id/edits/graph   the DAG and its branch points
POST /api/runs                   { fromRun, atNode } → render that point
```

Rendering is requested **by node**, never by a folded document. The server folds
`pathTo(node)` itself, so a client cannot submit a state corresponding to no history,
and the run row records which point produced the video.

---

## What an edit costs

```
script   0 to run, 1 reused
beats    0 to run, 1 reused
tts      0 to run, 8 reused
stt      0 to run, 8 reused
image    0 to run, 8 reused
compose  1 to run          ← the only recompute
render   1 to run
```

Compose plus render. Nothing else — no FLUX, no Whisper, no Kokoro.

Render is still **one unit**, so an edit re-encodes the whole video. Per-shot render
units would make it seconds; that is not built, and until it is, the UI should say
"re-encodes the whole video" rather than promise more.

---

## Not built

- **A deterministic parser for clip ops.** A footage film's instruction always goes to
  the `cutter` (`/edits/resolve` answers `needsModel`).
- **The model half.** `JsonSchema` in `shared/ollama.ts` cannot express `enum` or
  `anyOf`, so an op union cannot be constrained today. That is the prerequisite.
- **Editing narration text.** `BeatsOut` is read by four separate `plan()` calls, so an
  override means touching all four or inserting a stage between `beats` and its
  consumers. Change the script through `fixtures/<dir>/sources.md` instead.
- **Per-shot render units**, which is what would make an edit cost seconds.
