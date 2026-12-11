# 06 — Observability: every part of a run findable afterwards

*Design only. Written against the code at `1609ba8`; every path, symbol and number below
was checked against the tree and the manifest on 2026-12-12. Where this plan says a thing
does not exist, it looked.*

The ask, in the owner's words: "we need to plan this and understand how each part is
working then we will be trace and easy to do." `avs trace --llm` already does this for
prompts: every call is a row, ordered, hashed, readable six months later. This plan does
the same for everything else a run decides — and says plainly what it leaves invisible.

---

## 0. The decision in one paragraph

A run emits five kinds of thing, and today four of them travel through one string-typed
event, `stage:note`, and end up in a file this repo calls disposable. The fix is not a
better log. It is to make a **decision** a row — `run_decisions`, one new table, keyed by
a closed list of decision keys so that an unlisted key is a type error and every listed
key has a sentence in `avs explain` — to put each **measurement** on the row of the thing
it measures (`artifacts.out`, `stage_runs`) instead of in stderr, to keep **progress** as
the free-text transport it already is (never read back), to move sidecar **chatter** out
of the event stream into a file beside it with its tail folded into the **fault** it
explains, and to make the rule that separates them mechanical: *a decision has a key; a
measurement has a row; free text is progress; text we did not write is chatter.* ADR
0010 already decides all of this ("if it is not a column, it is not recorded"); this plan
applies it to the forty-six lines per forty-four runs that explain a film and are
currently one `rm -rf runs/` from gone. No new ADR is needed, because nothing in 0010 is
superseded — the plan is its consequence.

---

## 1. The evidence, verified

### 1.1 The owner's audit, re-measured

| What | Measured | Matches the audit |
|---|---|---|
| `artifacts` / `runs` / `stage_runs` / `llm_calls` / `run_artifacts` | 1579 / 44 / 303 / 121 / 1180 | yes |
| `edit_nodes` / `tool_calls` / `threads` / `messages` / `uploads` | 13 / 78 / 51 / 98 / 1 | yes |
| `runs/*/run.log` files | 44 (45 dirs, one has no log) | yes |
| event kinds across all logs | `stage:note` 1192 · `unit:done` 1172 · `stage:start` 301 · `run:end` 43 · `stage:skip` 9 · `unit:error` 7 | yes |
| bytes by kind | `stage:note` 173 KB of 338 KB total (51%) | — |
| per-run log | 83–106 lines, 11–16 KB | — |
| `manifest.db` | 4.1 MB | — |

Classifying every `stage:note` by a regex per kind (the script leaves **zero**
unclassified lines):

| Kind | Lines | What they are |
|---|---|---|
| progress | 854 | `frame N/N` 619 · `generating NxN steps=N` 95 · `section i/n` · `outlining …` · `writing image prompts` · `loading/warming/importing` |
| chatter | 166 | tqdm fragments 123 · python `warnings.warn` 28 · `Creating new KokoroPipeline` 14 · phonemizer warnings |
| measurement | 95 | `mlx peak memory: N GB` |
| decision | 46 | `N from photos, N generated` 15 · `generating at WxH for a WxH canvas (genScale)` 15 · `photo X (0.64)` 5 · `N images asked for` 3 · `unsupported, revising` 2 · `STILL UNSUPPORTED` 2 · … |
| finding | 16 | `P2 caption_flash · t=12.2s · …` — compose's film check, echoed |
| fault | 15 | `render failed after Nms` · `ffmpeg: <stderr line>` |

So: 46 decisions in 1192 lines, 3.9%. The owner's "roughly 50 buried in ~1150" holds.

### 1.2 Five things the audit did not show, found while verifying it

1. **Sidecar chatter is not live. It is post-mortem.** `streamJsonl` in
   `src/core/sidecar.ts:127-131` reads stderr with `new Response(proc.stderr).text()`,
   which resolves only when the process closes. In `runs/run_mxjbuy8h/run.log` every
   image-stage stderr line — four `generating 1280x720 steps=4`, four `mlx peak memory` —
   carries the timestamp `18:42:38.68`, one second *after* the fourth `unit:done`
   (`18:42:37.58`) and four minutes after the first. The same for tts and stt. The
   comment in `src/cli/report.ts:20` ("a model loading a 4 GB checkpoint says so on
   stderr. Dropping that leaves a long render looking identical to a hung one") and
   `docs/08-running.md:83` ("a sidecar logs before its slow phases") describe a behaviour
   the code does not have. Problem 3 is therefore not "noise interleaved with events"; it
   is "a dump appended after the fact, labelled as events".

2. **Two measurements are produced and thrown away.** `sidecars/mlx_image.py:99-102`
   returns `peakMemoryGB` in the result, and `ImageOut` in `src/stages/image/schema.ts`
   declares it (optional, with the comment "the honest input for the Governor's ramGB"),
   but `src/providers/image/mlx-flux2-klein.ts:131-134` builds `out: { imagePath, width,
   height }` and drops it — so it reaches the manifest only as a stderr line in a
   disposable file. Likewise every sidecar emits `{ type: "ready", loadMs }` and every
   provider `continue`s past it. `docs/08-running.md:89` tells people to "use the
   `peakMemoryGB` the sidecar reports"; nothing stores it.

3. **Which images were photographs is unrecorded.** `hybrid/photo-or-generate`
   dispatches to `local/folder` or `mlx/flux2-klein` (`hybrid-photo-or-generate.ts:126-144`)
   but the artifact row carries `providerId = hybrid/photo-or-generate` for all four
   images of run_mxjbuy8h, and `out` has no source field. The only record is the
   `stage:note` lines. `avs explain` cannot answer the owner's example question.

4. **The era string lives nowhere as a value.** `applyEra` folds it into the FLUX `style`
   param — which reaches `paramsHash` and is invisible after — and returns a note for the
   log. `recordBriefCalls` writes the model call to `llm_calls` (stage `brief`), so the
   era is recoverable only by parsing `response` JSON. Also: **no run has yet made that
   call** — `select count(*) from llm_calls where stage='brief'` is 0. run_mxjbuy8h
   started at 18:36:44 UTC (00:06 IST); the era commit `eef750f` is 00:29 IST. The
   "Roman Period" the owner quoted is the fixture in `test/cli/explain.test.ts:16`, not a
   recorded fact.

5. **A skipped stage leaves no row.** `runPipeline` emits `stage:skip` and `continue`s
   before `putStageRun` (`src/pipeline/run.ts:92-95`). Nine skips across the logs; zero
   rows in `stage_runs` say a stage was routed to `none`.

Two smaller ones: `explain-command.ts:51` hard-codes `notes: []` with a comment saying the
notes live in the log; and the chat's `explain` intent (`/why`, "why is this slow",
`src/shared/intent.ts:90`) produces `{ kind: "explain" }`, which `chat-turn.tsx`'s switch
has no case for — `default: return null`. Typing `/why` today renders nothing.

---

## 2. The taxonomy, and the rule that applies it

Five kinds, as the owner guessed, confirmed by the classification above (plus "finding",
which turns out to be a measurement already on a row — see below).

| Kind | What it is | Shape | Example from the logs |
|---|---|---|---|
| **decision** | a choice among alternatives that changed an artifact's bytes, and that cannot be read off the artifact | `{ key, value, detail? }`, key from a closed list | `image_source = generated` (no photo ≥ 0.55) · `gen_size = 1280x720` (canvas 1920x1080) · `era = …` |
| **measurement** | a number about a unit or a stage that stays true after the run | a column on that unit's or stage's row | `peakMemoryGB` on `artifacts.out` · `loadMs` on `stage_runs` |
| **progress** | where the run is; true only while it is happening | free text | `frame 210/300` · `section 2/2: Distribution` · `loading flux2_klein_4b` |
| **fault** | something that failed, and why | already typed: `unit:error`, `artifacts.error`, `stage_runs.failed` | `browser render failed`; the ffmpeg tail that explains it |
| **chatter** | text this repo did not write | raw stderr lines | tqdm, `warnings.warn`, HuggingFace download bars |

**The rule, which is what matters.** `stage:note` decayed because it was a *string*, and
a string accepts anything; the doc comment on `RunContext.report()` already says
"structured progress … not a log: anything durable belongs in a column" and twenty-three
call sites put decisions through it anyway, because there was no other door. Documentation
is advisory; a second method is binding. So the rule is enforced by type, not by judgement:

1. **A decision has a key.** `ctx.decide({ unitId, key, value, detail })`, where `key` is
   `RunDecisionKey`, a zod enum in one file. If you cannot name the key, it is not a
   decision. If the key is not in the enum, it does not compile.
2. **A measurement has a row.** It is a field of the unit's `out` (validated by the
   stage's own schema) or a column of `stage_runs`. If there is no row for the thing it
   measures, it is progress.
3. **Free text is progress.** `ctx.progress(unitId, message)` — the renamed `report()`.
   It is never read back by anything; `live.ts` shows it and the log carries it.
4. **A fault is a `unit:error`.** Its diagnostic tail goes *into* the error string, not
   beside it as notes.
5. **A line we did not write is chatter.** Everything arriving through `onLog`. It goes to
   a file, never to an event.

The question at a call site is one: *do I have a key?* The question at review is one:
*is this key in the enum, and does explain have a sentence for it?*

Two things the owner's list did not separate, decided here:

- **A finding is a measurement already on a row.** `compose` runs `checkTimeline()` and
  emits each finding as a note (`src/stages/compose/stage.ts:89-91`), but the findings are
  derived from the compose artifact's `out.timeline`, which is durable, and
  `explain-command.ts:60` recomputes them from it. Storing them again would be the two
  mechanisms ADR 0010 forbids. They stay as live progress lines and are read from the
  artifact afterwards.
- **A retry that is already a call is progress.** `outline attempt 2/3 unusable, retrying`
  is recorded already: `llm_calls.purpose` is `outline:2`. Rule 2 applies.

---

## 3. What is durable, what is not, and what each costs

ADR 0010's rule, applied kind by kind:

| Kind | Durable? | Where | ADR 0010 reasoning | Cost per run |
|---|---|---|---|---|
| decision | **yes** | `run_decisions` | It explains bytes and is not reconstructible from them: `paramsHash` hides the era, the router's id hides the delegate, `in` is not stored so "asked 1920x1080, generated 1280x720" is gone. If it is not a column, `avs explain` lies by omission. | 8–25 rows (measured: 46 decision lines over 44 runs is the *current* rate at ~1/run; per-unit `image_source` adds 4–14). ~150 B/row → ≤4 KB. ≤25 inserts against 1180 `run_artifacts` inserts the same run already makes. |
| measurement | **yes** | `artifacts.out` (unit), `stage_runs.load_ms` (stage) | A number about a unit will be looked for on the unit's row, and the row exists. No new write: `out` is already written; `load_ms` rides the existing `putStageRun`. | 0 extra writes. +8 bytes per image row, +1 column. |
| finding | already | the compose artifact | derived, so never stored twice | 0 |
| fault | already | `artifacts.error` (capped at 2000 chars by `CommandError`), `stage_runs.failed` | the one gap is the sidecar's last lines, which today reach nobody when a sidecar dies unexplained (`sidecar.ts:162-167` throws "exited N without reporting a reason" with the stderr already consumed) | 0 extra rows |
| progress | **no** | `runs/<id>/run.log` only | Its truth expires. Recording expired truths is exactly "the one nobody reads will be the one that is wrong". The log is a **transport** between the child and the server (`supervise.ts` tails it, `live.ts` folds it), not a record; ADR 0010 is not violated by a transport, only by a second source. | 0 rows. Per-frame rows would be 9,000 inserts for a 300-frame render; at ~0.2 ms each in WAL that is ~2 s on a 33 s render plus WAL churn, for data nobody reads back. Not proposed. (The provider already throttles to one line per second of film: `browser-hyperframes.ts:153-156`; 300 frames at 30 fps is 10 lines, a 20-minute film ~1,200.) |
| chatter | **no** | `runs/<id>/stderr.log`, streamed live; last 40 lines folded into a fault | not ours; useful once (when a sidecar dies) and that use is served by the fault | ~30 lines, a few KB, appended to a file the supervisor never parses |

Skipped stages: durable, by reusing `stage_runs` — a row with `providerId: "none"`,
`planned: 0`. No new table.

---

## 4. The schema change

One table, one column, one pass-through. Migrations are generated (`bun run db:generate`,
ADR 0008), never hand-written; the populated-database case in
`test/core/migrations.test.ts` already exists and covers the new column because it is
nullable.

**New file `src/core/db/decisions-schema.ts`** (not `schema.ts`, which is at 191 lines),
added to the `schema:` list in `drizzle.config.ts` — the comment there is right that
omitting a file generates a migration *deleting* its tables, so this is a required edit,
not an optional one:

```ts
export const runDecisions = sqliteTable("run_decisions", {
  runId: text("run_id").notNull(),
  seq: integer("seq").notNull(),              // order within the run; nextSeq() as tool-log does
  stage: text("stage").notNull(),             // "brief" for the ones made before the pipeline
  unitId: text("unit_id").notNull(),          // "-" for a stage-level decision
  key: text("key").notNull(),                 // RunDecisionKey — closed in TS, free in SQL
  value: text("value").notNull(),
  detail: text("detail"),                     // the alternative, or the number that decided it
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [primaryKey({ columns: [t.runId, t.seq] }), index("run_decisions_run").on(t.runId, t.stage)]);
```

`(runId, seq)` as the key, with `seq` from a count query, is the `tool_calls` design and
for the same reason (`tool-log.ts:47-54`): the brief writes rows before the pipeline's
counter starts, and a local counter would collide and `onConflictDoNothing` would lose
rows silently.

**`src/core/run-decision.ts`**: the enum. Today's keys, one per emitter in §5:

```ts
export const RunDecisionKey = z.enum([
  "images", "attached_images", "era",            // the brief
  "provider_skipped", "stage_skipped",           // the pipeline
  "image_source", "gen_size", "reference_fallback", "image_shortfall",   // image
  "voice",                                        // tts
  "grounding_revised", "grounding_unsupported",   // script
]);
```

**`src/core/decision-log.ts`**: `putRunDecision`, `nextDecisionSeq`, `runDecisionsFor` —
the shape of `tool-log.ts`, ~50 lines.

**`stage_runs.load_ms`**: `integer("load_ms")`, nullable, in `schema.ts` (191 → ~195
lines; the next addition to that file must split it). Written by `putStageRun` from a
value the provider hands the context (§5, kokoro/whisper/flux).

**`ImageOut.peakMemoryGB`**: no schema change; the provider stops dropping it. Not a
behaviour change in the CLAUDE.md sense — identical pixels, one more field on the row —
so no `meta.version` bump; older rows simply lack it and explain prints "not recorded".

**`RunEvent`** (`src/pipeline/run.ts`) gains one member:

```ts
| { kind: "stage:decision"; stage: string; unitId: string; key: RunDecisionKey; value: string; detail?: string }
```

`stage:note` keeps its name and becomes, by documentation on the union, *progress only*.
Renaming it would make every existing log unreadable to `rehydrate()`; the name costs
nothing once decisions have left it.

**`docs/SCHEMAS.md`** rows to claim: `runDecisions` / `RunDecisionRow`,
`RunDecisionKey`, `RunDecisionIn` / `RunDecision`. (`Decision` is taken by
`src/core/decision.ts`, the director's answer shape — hence the prefix.)

---

## 5. Every emitter, walked

The brief named `ctx.note(...)`; the actual surface is `RunContext.report()`
(`src/core/run-context.ts:85`) → `hooks.note()` (`src/pipeline/context.ts:63`) →
`emit({ kind: "stage:note" })` (`src/pipeline/run.ts:73`). Twenty-three `ctx.report`
sites, one direct emit in the pipeline, one in the CLI, three `onLog` wirings.

| Site | Today | Becomes | Why |
|---|---|---|---|
| `pipeline/run.ts:117` `skipping ${runner.id}: ${reason}` | note | **decision** `provider_skipped` value=`runner.id` detail=reason; the pipeline writes the row itself (it has `db`) | `stage_runs.providerId` records who did the work, not who was passed over |
| `pipeline/run.ts:93` `stage:skip` | event only | event **and** a `stage_runs` row `{ providerId: "none", planned: 0 }` | a stage routed to none is a fact about the run |
| `cli/index.ts:149-153` brief notes as `stage:note` on `script` | note | `applyBrief`/`applyEra` return `RunDecision[]` (`images`, `attached_images`, `era`); `brief.ts` writes rows with `stage: "brief"` beside `recordBriefCalls`, and the CLI logs them as `stage:decision` for the live card | the era string gets a column; `explain-command.ts:51` deletes `notes: []` |
| `stages/compose/stage.ts:90` findings | note | **progress** | derived from the compose artifact; read back from there |
| `providers/render/ffmpeg-kenburns.ts:93` `render failed after Nms` | note | **delete** | `unit:error` carries the error; `artifacts.durationMs` is written for error rows too (`persist.ts:39`) |
| `providers/render/browser-hyperframes.ts:156` `frame N/N` | note | **progress**, unchanged | already throttled to one per second of film |
| `browser-hyperframes.ts:169` `browser render failed after` | note | **delete** | as kenburns |
| `browser-hyperframes.ts:170` `ffmpeg: ${line}` ×N | notes | **fault detail**: join `lastComplaints` into the `error` string of the yielded result | lands in `artifacts.error`, which `avs trace --failed` already prints |
| `providers/beats/ollama-qwen-beats.ts:132` `writing image prompts for N beats` | note | **progress** | |
| `providers/script/ollama-qwen.ts:135` `outlining "…" (~N words)` | note | **progress** | |
| `ollama-qwen.ts:147` → `script-prompts.ts:169` `outline attempt i/3 unusable, retrying` | note | **progress** | `llm_calls.purpose` = `outline:i` already records it |
| `ollama-qwen.ts:155` → `write-sections.ts:32` `section i/n: heading` | note | **progress** | |
| `shared/grounding.ts:155` `unsupported, revising: a, b` | note | **decision** `grounding_revised` value=the claims | which facts were cut is the question a person asks of a thin script |
| `grounding.ts:165` `STILL UNSUPPORTED after revision` | note | **decision** `grounding_unsupported` | we chose to ship it anyway; that choice must be on a row |
| `providers/image/local-folder.ts:81` `only N images for M beats` | note | **decision** `image_shortfall` value=`N/M` detail=`cycle` or `last repeats` | |
| `local-folder.ts:109` `name.jpg (WxH)` | note | **progress** | `out.imagePath`, `out.width/height` are on the row |
| `providers/image/mlx-flux2-klein.ts:86` `no reference images …; falling back` | note | **decision** `reference_fallback` value=`text-to-image` detail=the dir | |
| `mlx-flux2-klein.ts:107` `generating at WxH for a WxH canvas (genScale s)` | note | **decision** `gen_size` value=`1280x720` detail=`canvas 1920x1080 · genScale 0.67`, unitId `-` | `in` is not stored; only the hash is |
| `mlx-flux2-klein.ts:119` `onLog → ctx.report("image", line)` | note (post-mortem) | **chatter** → `ctx.chatter(line)` → `runs/<id>/stderr.log`; the `ready` event's `loadMs` → `ctx.loadedIn(ms)` → `stage_runs.load_ms`; `event.peakMemoryGB` → `out` | |
| `providers/image/hybrid-photo-or-generate.ts:109` `photo X (0.64 after 0.71)` | note | **decision** `image_source` value=`photo` detail=`X · 0.64 (0.71 before the reuse penalty)` per unit | |
| `hybrid-photo-or-generate.ts:124` `N from photos, N generated` | note | **delete**; emit `image_source = generated` detail=`no photo ≥ ${threshold}` for each unit in `forGenerate` instead | the summary is a sum over the rows; explain prints it |
| `providers/stt/mlx-whisper.ts:58` `onLog` | chatter as note | **chatter**, plus `loadedIn` | |
| `providers/tts/mlx-kokoro.ts:47` voice warning | note | **decision** `voice` value=`voiceFor(...)` detail=the warning text | the voice is a param (hashed); the fact that it was a fallback is not |
| `mlx-kokoro.ts:61` `onLog` | chatter as note | **chatter**, plus `loadedIn` | |
| `core/sidecar.ts:127-131` stderr `.text()` | burst at exit | stream `proc.stderr` by line as stdout is streamed, splitting on `\r` as well as `\n` so tqdm does not arrive as one line; keep a 40-line ring; on an unexplained non-zero exit put the ring in the `CommandError` | makes `onLog` live for the first time; makes a dead sidecar's last words reach `artifacts.error` |

`RunContext` after the change: `progress(unitId, message)` (renamed from `report`;
`tsc` finds every caller and every fake context in `test/`), `decide(d)`,
`chatter(line)`, `loadedIn(ms)`, `recordLlm(call)`. `ContextHooks` in
`pipeline/context.ts` gains `decide` and `chatter`; the pipeline wires `decide` to a row
and a `stage:decision` event, `chatter` to the file. `cli/report.ts` prints decisions as
`→ key: value (detail)`, progress as `· message` as today, and chatter dim on stderr —
live, which it has never been.

`src/pipeline/run.ts` is at 198 lines and `src/cli/index.ts` at 200; neither takes a line
without a split. Named: the freshness/reuse loop (`run.ts:121-146`) to
`src/pipeline/fresh.ts`; the brief block (`index.ts:122-156`) to `src/cli/run-brief.ts`.

---

## 6. What `avs explain` shows: run_mxjbuy8h

Honesty first: run_mxjbuy8h's decisions were written to `run.log` only, and ADR 0010 says
the log is not a source, so this plan does **not** backfill. After the slices land,
`avs explain --run run_mxjbuy8h` prints its decided sections as
`none recorded — this run predates run_decisions`. What follows is the same topic run
again under `fast-animated` after S0–S3, with every number that would be unchanged taken
from the real run (`stage_runs`, `llm_calls`, `run_artifacts`) and the two that would be
new marked.

```
run_mxjbuy8h · fast-animated

  "How a Roman aqueduct carried water"

decided before the run:
  images            4                              4 sentences, 4 beats
  era               <qwen's answer>                from qwen2.5:7b-instruct · leads the style of every image   ← not yet observed on any real run

decided during the run:
  image    gen_size          1280x720              canvas 1920x1080 · genScale 0.67
  image    image-0000  source  generated           no photo ≥ 0.55
  image    image-0001  source  generated           no photo ≥ 0.55
  image    image-0002  source  generated           no photo ≥ 0.55
  image    image-0003  source  generated           no photo ≥ 0.55

model calls:
  brief    era           ~1s    qwen2.5:7b-instruct  instruction ········   ← new row; duration unknown until it runs
  script   outline:1    14.9s   qwen2.5:7b-instruct  instruction b4dd789b
  script   section       5.6s   qwen2.5:7b-instruct  instruction b4dd789b
  script   section       5.8s   qwen2.5:7b-instruct  instruction b4dd789b
  beats    beats        16.2s   qwen2.5:7b-instruct  instruction 58b48a78

where the time went:
  image      300.8s  4 made, 0 reused  [hybrid/photo-or-generate]   load <ms> · peak 5.33 GB   ← load_ms new; peak from out
  render      33.1s  1 made, 0 reused  [browser/hyperframes]
  script      26.3s  1 made, 0 reused  [ollama/qwen]
  beats       16.2s  1 made, 0 reused  [ollama/qwen-beats]
  tts          6.3s  4 made, 0 reused  [mlx/kokoro]                 load <ms>
  stt          4.8s  4 made, 0 reused  [mlx/whisper-small]          load <ms>
  music        0.3s  1 made, 0 reused  [ffmpeg/bed]
  compose      0.0s  1 made, 0 reused  [pure:compose]

the file:
  30.6s  1920x1080  audio ? dB peak

what the check says:
  P2   caption_flash        t=12.2s · "could withstand the test of time." is on screen 1440ms → needs 1725ms — the narration is too fast here, say less

  it cannot see a picture: period, subject and whether an image matches
  its beat are invisible to every rule. Open a frame.
```

Three notes on the example. The per-image `0.55` is `params.threshold`; carrying the best
*missed* score ("best photo 0.41") needs `bestByEmbedding` to return it on a miss — do
it if it is a few lines, otherwise the threshold alone is honest. The `peak 5.33 GB` is
the number the sidecar reported for this very run, from the log; after S0 it comes from
`artifacts.out` instead. `audio ? dB peak` is unchanged by this plan: `explain-command.ts`
calls `probeFile` and never computes loudness although `loudnessOf` exists in
`shared/video-probe.ts` — a derived measurement, one call away, listed in S0 as a
freebie, not a goal.

---

## 7. The live path

**Today.** `avs run` appends one line per `RunEvent` to `runs/<id>/run.log`
(`cli/run-log.ts`); `follow()` polls it every second (`supervise.ts:61-98`), `applyLog`
parses, `live.apply` folds into `RunView`, SSE fans out, and `use-run.ts` refetches the
whole view on every event. The run card (`chat-turn.tsx` `RunTurn` → `Hero` +
`FrameGrid` + one `StageRow` per stage) shows the newest note in the collapsed header and
every note in the open body; a finished stage collapses to "thought for 12.3s". A
director's turn is a different surface: `director-turns.ts` keeps `steps` in memory,
`ThinkingTurn` polls `/api/turns/:id` at 400 ms, and after it ends `TurnTrace` ("Show
the reasoning") reads `tool_calls` rows.

**After.** Nothing in the mechanism changes — the log stays the only contract, `follow()`
still re-reads from byte zero on restart, `parseLogLine` accepts any `kind` containing a
colon so old logs still parse. Three visible changes:

1. `StageView` gains `decisions: { unitId, key, value, detail? }[]` (mirrored in
   `ui/src/lib/types.ts`); `live.apply` folds `stage:decision` into it. `StageRow` shows
   decisions as fixed lines above the scrolling progress, and a finished stage collapses
   to its decisions — `image · 4 generated, 0 photos · 1280x720` — instead of
   "thought for 300.8s". Progress in the body is capped at the last 50 lines in `live.ts`;
   a 20-minute film would otherwise hold ~1,200 frame lines per rehydrated run.
2. Decisions whose stage is `brief` have no stage row; `RunView` gains `decided` for them
   and `Hero` prints them under "making 'topic'": `4 images · era: Roman imperial`.
3. `/why` gets a card. `GET /api/runs/:id/explain` returns `RunFacts` (the gatherer in
   `explain-command.ts` moves to `src/shared/explain-facts.ts` so the route and the
   command share it; `explain.ts` stays the pure text shaper for the terminal), and
   `chat-turn.tsx` gains an `ExplainTurn` rendering the same sections.

**Do the run card and the director's steps converge?** In shape, yes, and the plan makes
the shape explicit: each is *ephemeral steps for the wait* (progress lines in the log /
`steps` in memory) plus *durable rows for afterwards* (`run_decisions` / `tool_calls`)
plus a disclosure that reads the rows (`StageRow`'s decisions / `TurnTrace`). In code, no:
one lives minutes over SSE, the other seconds over polling, and merging two components
for a shared *idea* is the generalisation ADR 0011 says to wait for. The two tables are
the second real implementation; if a third appears, generalise then.

The staleness clock (`isStale`, 120 s) is untouched by moving chatter out, because chatter
never kept it alive — it arrived at process exit. Streaming stderr to `stderr.log` would
*help* a first-run weight download that exceeds two minutes with no event, if `follow()`
also takes that file's mtime as progress: one extra `statSync` per poll, with a test in
`supervise.test.ts`.

---

## 8. The gate

The honest answer: **no new script in `bun run check`** (which is 14 commands as of
`package.json`, not 15 or the twelve `docs/06-build-order.md` says). The failure the
owner wants — "a decision emitted in a way nothing can read back" — is caught by two
existing gates once the types exist:

1. **`tsc`.** `ctx.decide` takes `RunDecisionKey`; a key not in the enum does not
   compile. A decision cannot be a string, so it cannot land in progress by accident.
2. **`bun test`.** `test/cli/explain.test.ts` gains: *"every `RunDecisionKey` has a
   sentence"* — iterate `RunDecisionKey.options`, shape one decision per key, assert
   `explainRun` prints the key's value. A key added without a reader fails here, naming
   the key. And `test/pipeline/decisions.test.ts`: *"a provider's `decide` is a row that
   `runDecisionsFor` returns in order, and a `stage:decision` event the live view folds."*

A grep-style gate over progress strings (`scripts/conventions.ts` is the pattern) was
considered and rejected: it would guess decisions from vocabulary, which is the judgement
the taxonomy exists to remove. What *is* worth one grep in `conventions.ts`: no file under
`src/` may call `report(` on a `RunContext` after the rename — but `tsc` already does that.

---

## 9. Slices

Hours are focused work including the failing test first, the gates and the docs line.
Each ends with `bun run check` green and something a person can see. Calibration: the
`llm_calls` commit (`515a91e`: table, context, trace view, redo) was 1,477 insertions;
`tool_calls` (`e63c101`) 1,308.

| # | Slice | First failing test | Visible | Hours |
|---|---|---|---|---|
| **S0** | **A measurement is a column on its row.** FLUX passes `peakMemoryGB` through to `out` (extract the event→out mapping into a function so it is testable without a sidecar); `explain` prints `peak N GB` on the image line and computes loudness for "the file" (`loudnessOf` from `video-probe.ts`). | `test/providers/flux-out.test.ts`: *"a `result` event carrying `peakMemoryGB: 5.33` yields an `out` that parses under `ImageOut` with the field present"*; `explain.test.ts`: *"an image stage with a peak prints it"* | `avs trace --unit image-0000` on the next real run shows `peakMemoryGB` in `out`; `avs explain` says `audio -7.1 dB peak` instead of `?` | 1.5 |
| **S1** | **Decisions are rows.** `decisions-schema.ts` + `drizzle.config.ts` + generated migration; `run-decision.ts` (enum); `decision-log.ts`; `ctx.decide` and `stage:decision`; `live.ts` fold + `StageView.decisions`; `report.ts` prints `→`; the first three emitters: `image_source` (hybrid, per unit, replacing the summary line), `gen_size` (flux), `provider_skipped` (pipeline, after the `fresh.ts` split); `explain` gains "decided during the run"; SCHEMAS rows; `docs/03-pipeline.md` "What a run records" row. | `test/pipeline/decisions.test.ts` (mock profile, fake provider calling `decide`): *"the row is in `run_decisions` with seq 0 and the event is in the log"*; `explain.test.ts`: *"every `RunDecisionKey` has a sentence"*; `migrations.test.ts`: *"the `run_decisions` migration applies to a populated manifest"* | `avs run fixtures/demo --profile hybrid-fast` then `avs explain` shows `image-0002 source photo peter-parker.jpg · 0.64`; `rm -rf runs/` and it still does | 5 |
| **S2** | **The brief, the rest of the emitters, the rename.** `applyBrief`/`applyEra` return decisions (`images`, `attached_images`, `era`) written with `stage: "brief"` (the `index.ts` block moves to `run-brief.ts`); `explain` "decided before the run" reads the table and `notes: []` dies; `grounding_revised`, `grounding_unsupported`, `image_shortfall`, `reference_fallback`, `voice`; `stage_skipped` as a `stage_runs` row; the two `render failed after` notes deleted and ffmpeg's tail folded into `error`; `report` → `progress` everywhere; the taxonomy as the doc comment on `RunEvent`. | `test/cli/brief-era.test.ts`: *"the era decision is a row with stage `brief` and its value is the string, not JSON"*; `test/shared/grounding.test.ts`: *"a revision emits `grounding_revised` naming the cut claims"*; `test/pipeline/chain.test.ts`: *"a stage routed to none has a `stage_runs` row with provider `none`"* | `avs explain` prints `era: …` for the first time from a real run — this will be the first run ever to record the era call (0 rows today) | 3 |
| **S3** | **Chatter leaves the stream.** `streamJsonl` streams stderr by line (`\r` too), 40-line ring into `CommandError`; `onLog` → `ctx.chatter` → `runs/<id>/stderr.log` and dim on `avs run`'s terminal; `ready.loadMs` → `ctx.loadedIn` → `stage_runs.load_ms` (generated migration); `follow()` counts `stderr.log` mtime as progress; `docs/08-running.md` "it looks hung" rewritten to name `stderr.log` and `load_ms`. | `test/core/sidecar-jsonl.test.ts`: *"stderr lines arrive before the first result, not after the last"* (a fake python script that writes stderr, sleeps, then a result); *"an unexplained exit's error contains the last stderr lines"*; `supervise.test.ts`: *"a run whose sidecar is still writing stderr is not stale"* | `avs run` shows `loading flux2_klein_4b` *while* it loads; `run.log` for a FLUX run shrinks by the 166-line chatter share; `avs explain` shows `load 4.8s` on image | 3 |
| **S4** | **The card and `/why`.** `StageRow` renders decisions and collapses to them; `Hero` shows brief decisions; progress capped at 50 in `live.ts`; `explain-facts.ts` shared by the command and `GET /api/runs/:id/explain`; `ExplainTurn` for the `explain` reply kind. | `ui/.../stage-row.behaviour.test.tsx`: *"a done stage with decisions headlines them, not 'thought for'"*; *"a decision line survives when progress scrolls past 50"*; `ui/.../explain-turn.test.tsx`: *"`/why` renders the stage timings worst-first and the decisions"*; `test/api/server.test.ts`: *"the explain route returns the same facts the command prints"* | type `/why` under a film and see where the time went and what was decided, in the chat | 4 |

Total ≈ 16.5 h. Dependencies: S1 needs nothing but S0's habit; S2 needs S1; S3 is
independent of S1/S2 (touches `sidecar.ts`, `context.ts`, `supervise.ts`); S4 needs S1
and S2. S0 is the first because it is an hour, it is provable with a unit test and one
`avs trace --unit`, and it teaches rule 2 before rule 1 adds a table.

New tables: one. New columns: one. New CLI flags: none (`avs explain` grows two sections;
`avs trace --decisions` is deliberately not added until someone asks for it). New
intents: none. Nothing in `src/core/` beyond the schema file, the enum and the log module;
`src/pipeline/run.ts` gains one event and one row and loses a split.

---

## 10. What this does not make visible

**A picture.** The strongest finding of the night stays the strongest: a film about a
Roman aqueduct rendered men in hard hats and every gate passed. After this plan the record
of that image says `image-0002 · generated · 1280x720 · 86.2 s · peak 5.33 GB · parents
beats-0000 · prompt hash …` and still cannot say "hard hats". No row, no rule and no
trace sees pixels. That is plan 03 §6's work — the `review` stage with `ffmpeg/luminance`
and `ollama/qwen-vl`, each verdict an artifact row — and it is out of scope here on
purpose: this plan makes every decision *findable*; that one makes a model's description
of a frame a fact on a row, which then shows up in `avs explain` through the same
"what the check says" section without a line of this plan changing. The era decision
(S2) is the nearest thing this plan offers against that specific failure: the row that
says what century the shot designer was told, so the next hard hat is at least a
diagnosable "told Roman, drew modern" rather than an unrecorded nothing.

Also not visible, said plainly:

- **Why a model answered as it did.** `llm_calls` has prompt and response; it has no
  reasoning, because a local 7B gives none. "Which instruction" is answerable (the hash);
  "why that outline" is not.
- **Thermal state.** The Governor is a mutex with no pacing (`governor.ts:8`); nothing
  samples `pmset -g therm`. A render that throttled looks like a slow render. A
  `stage_runs.throttled` column is a future measurement with no emitter today.
- **Lease wait.** `stage_runs.durationMs` includes it and does not separate it. On a
  single-process run it is near zero; it would matter only if the Governor ever admitted
  concurrent light leases.
- **The input of a unit.** `artifacts` stores `inputHash` and `out`, not `in`. `gen_size`
  papers over the one case that bit; the general "what exactly was this unit asked" is a
  trace feature `--unit` cannot give and this plan does not add — the beats artifact
  upstream usually answers it.
- **Progress after the fact.** By rule. If a person wants "how long was it on frame 210",
  the answer is that nobody keeps that, and the plan says so rather than keeping it badly.
- **The old runs.** The 46 decision lines in today's 44 logs stay where they are. The log
  is not a source.
