# Architecture — from a typed prompt to a narrated video

*Read this to see the whole path at once: what happens, in which process, in which file,
when someone types "make a video about X" and a video comes out. The per-topic docs in
`docs/` go deeper on each piece; this one is the thread through them.*

This was written against the code as it stands, not against the other docs. Where a
doc and the code disagree, the code wins and the disagreement is called out in a line.

---

## What this is, in one paragraph

ai-video-studio turns a topic into a 10–25 minute narrated story video — script, voice,
images, motion and captions — entirely on a fanless 16 GB M4 MacBook Air, with no API
and no marginal cost. One text box drives all of it: a topic generates, an instruction
edits, "render it" renders. The shape of the architecture follows from one constraint:
**only one heavy model fits in memory at a time**, so the work is a deterministic DAG of
stages, each stage runs one model over its whole batch and unloads, and every artifact
is content-addressed so that nothing is ever computed twice.

There is **no agent framework and no model in the control loop**. The units of work are
pipeline *stages* served by *providers*; what the chat does with an utterance is decided
by regular expressions (`src/shared/intent.ts`), and ADR 0013 records why. The word
"agent" below, where it appears, is only ever a quotation.

---

## 1. The main flow: one prompt, one video

Three processes are involved, plus the models' own processes.

| Where | What runs there | Started by |
|---|---|---|
| **Browser** | `ui/` — React. The chat page, the composer, the live run card. | you, at `http://127.0.0.1:4321` |
| **Server** | `src/api/` — Hono. Routes the utterance, spawns renders, tails their logs, serves SSE. | `bun run ui` → `src/api/index.ts` |
| **Detached child** | `src/cli/index.ts run …` — the pipeline. Owns the Governor, the manifest writes, the model processes. | `spawnRun()` in `src/api/supervise.ts` |
| **Sidecars** | `sidecars/mlx_*.py` — one Python process per stage batch; `ffmpeg`; the Ollama daemon over HTTP. | `src/core/sidecar.ts` / `src/shared/ollama.ts`, from inside the child |

Mermaid needs a browser. This is the same flow in a terminal, `cat` and it is there:

```text
  YOU TYPE                     SERVER  (bun run ui, one process, never blocks)
  ────────                     ──────────────────────────────────────────────
  "make a 20        POST      splitNotes      request vs pasted notes
   second animated  ───────▶   contextFor      compose artifact + live.list busy
   reel with three              replyTo ──▶ routeIntent      deterministic, NO model
   images about                     │        reads the whole brief from the sentence:
   the deep sea"                    │        topic · animated? · how long · how many
                                   ├─ generate ─▶ spawnRun ──┐  writes topic.txt
      ◀── 202 {kind:"run"} ────────┤                         │  + sources.md
                                   ├─ edit ────▶ edit_nodes  │  then detaches
                                   ├─ render ──▶ submitEdit  │
                                   └─ undo ────▶ head := parent
                                                             │
  ┌──────────────────────────────────────────────────────────┘
  │  DETACHED CHILD  (avs run — outlives a server restart; owns the Governor)
  ▼
  topic ─▶ script ─▶ beats ─▶ ┌─ image ─┐ ─▶ compose ─▶ render ─▶ video.mp4
                              └─  tts  ─┘      pure IR      │
                                   │  │          ▲          ├─ ffmpeg/kenburns
                                   │  │          │          │    stills, hard cuts,
                                   │  │          │          │    near real time
                                   │  │          │          └─ browser/hyperframes
                                   │  │          │               Chrome seeks a paused
                                   │  │          │               timeline frame by frame:
                                   │  │          │               blur swaps, eased moves,
                                   │  │          │               captions that arrive
                                   │  │          ▲
                                   │  └─▶ stt ─────┘  word timings for captions
                                   │
                                   └─ one heavy model at a time (11 GB budget)
                                      FLUX | Kokoro | Whisper | Ollama
                                      each: lease ─▶ batch ─▶ unload

  every unit ──▶ artifacts/manifest.db   (artifactId = hash of everything that
       │                                  made it; a re-run that hashes the same
       │                                  is a cache hit, not a model call)
       └──────▶ runs/<id>/run.log        (JSONL, append-only)
                      │
                      │  server tails it, 1s poll
                      ▼
                 live.apply ─▶ SSE /api/runs/<id>/events ─▶ the card in your chat
```

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser ui/
    participant S as Server src/api
    participant M as Manifest artifacts/manifest.db
    participant C as Child avs run
    participant P as Sidecar or daemon
    participant L as runs/id/run.log

    B->>B: Composer onSubmit, ChatPage.send
    B->>S: POST /api/chat text, threadId, runId?, head?
    S->>S: splitNotes: request vs pasted bullet notes
    S->>M: contextFor: compose artifact of runId, shotFacts
    S->>S: replyTo in chat-reply.ts, routeIntent in intent.ts
    Note over S: generate, edit, render, undo, frames, shots, explain, unknown. No model.
    S->>M: appendMessage you, then studio reply
    S->>S: spawnRun: live.begin, writeFixtureSync topic.txt sources.md
    S-)C: spawn bun run src/cli/index.ts run, detached, unref
    S-->>B: 202 kind run, runId
    B->>S: EventSource GET /api/runs/id/events
    S-->>B: snapshot of RunView
    S->>L: follow: poll every 1s, applyLog, live.apply
    C->>M: putRun: topic, sources, profile, format, seed, edits
    loop each stage in topoSort order
        C->>C: resolveChain from profile, stage.plan, isFresh per unit
        C->>L: stage:start units reused providerId
        C->>C: governor.lease: load hook
        C-)P: one process per batch, JSONL jobs on stdin
        P--)C: ready, then result per unit on stdout, chatter on stderr
        C->>M: manifest.put artifact row, linkRunArtifact
        C->>L: unit:done or unit:error, stage:note
        C->>C: unload hook, lease released
        C->>M: putStageRun
    end
    C->>L: run:end status outputs
    S-->>B: SSE event per log line, then end
    B->>S: GET /api/runs/id and /frames on each event
    B->>S: GET /api/file?path=artifacts/.../render-0000-xxxx.mp4
```

What the diagram buys: the three process boundaries are the three failure domains. A
server restart does not kill a render, because the child is detached and the server only
*reads* `run.log` (`supervise.ts`). A sidecar crash loses one unit, because results are
persisted per unit as they stream (`pipeline/run.ts`, ADR 0002). A browser reload loses
nothing, because a message holds a `runId` and the card rebuilds itself from the
snapshot and the manifest (`docs/11-chat.md`).

### The hops, with the real names

**Browser.** `ui/src/components/composer.tsx` is the only control on the page. Enter
calls `onSubmit`; `ui/src/pages/chat-page.tsx` `send()` records a `you` turn, ensures a
thread exists (`useThread.start()` → `POST /api/threads`), and posts
`{ text, threadId, runId?, head? }` to `/api/chat`. `runId` and `head` are the thread's
*position*: the run it stands on and the edit node it stands on, rebuilt from the
replayed messages by `positionOf()` in `ui/src/lib/use-thread.ts`. The browser keeps
only the open thread's id in `localStorage` (`avs.thread.open`); the messages live on the
server.

**Server, deciding.** `src/api/chat.ts` is deliberately thin. It calls
`splitNotes()` (`src/shared/split-notes.ts`) to separate the request from a bulleted
block of notes pasted under it — those notes become the script's grounding. It builds a
`ChatContext` from the manifest: the Timeline of the current run (the `compose` artifact
that run *used*, via `artifactsUsedBy`), the `shotFacts()` the edit parser needs, and
`busy`, which is whether `live.list()` holds a running run. Then it calls `replyTo()`.

`src/api/chat-reply.ts` is pure — no spawning, no database, no model — so the decision
is testable without a render. It calls `routeIntent()` in `src/shared/intent.ts`, which
tries the `GENERATE` patterns first ("make a video about X", "/run X"), then, *only if
the thread stands on a run*, `UNDO`, `RENDER`, `SHOW_FRAMES`, `SHOW_SHOTS`, `EXPLAIN`,
and last `parseInstruction()` for an edit. Anything else is `unknown`, and `replyTo`
turns that into `needs-model` with a hint — an honest refusal, not a guess. For
`generate` and `render` it refuses when `busy`, because **the Governor is per-process
and only the server can see that another render exists**.

**Server, acting.** On `generate`, `chat.ts` mints `run_<base36 time>` and calls
`spawnRun()` in `src/api/supervise.ts` with the chat's defaults: profile
`hybrid-fast`, format `long`, four minutes, every registered stage in topo order.
`spawnRun` registers the run in `src/api/live.ts` (so the page can show the stages
greyed out at once), writes `runs/<id>/fixture/topic.txt` and, if notes were pasted,
`sources.md` (`src/api/fixture-dir.ts` — a typed topic becomes a fixture directory
rather than a second channel through the pipeline), then spawns
`bun run src/cli/index.ts run <fixtureDir> --profile … --format … --run-id <id>`
**detached and unref'd**, with stderr to `runs/<id>/spawn.err`. It answers 202
immediately and starts `follow()`.

**Server, watching.** `follow()` polls `runs/<id>/run.log` once a second, feeds whole
lines to `applyLog()` (`src/api/run-log-parse.ts`), which folds each `RunEvent` into the
in-memory `RunView` in `live.ts` and fans it out to SSE subscribers. The route
`GET /api/runs/:id/events` in `src/api/server.ts` sends a snapshot first, then every
event, with a 15 s ping so a sleeping laptop does not drop the connection during a
three-minute FLUX image. If the log is silent for longer than two minutes — longer than
one FLUX image — `markInterrupted()` fails the run rather than spin forever. On boot,
`rehydrate()` rebuilds every run view from the logs on disk and resumes following any
that has no terminal record.

**Child, running.** `src/cli/index.ts` loads `profiles/<id>.yaml` and
`formats/<id>.yaml` (`src/core/config/load.ts`), reads `topic.txt` and `sources.md`,
opens `artifacts/manifest.db`, and calls `runPipeline()` with `onEvent` wired to both
stdout and `makeRunLog()` (`src/cli/run-log.ts`), which appends one
`<ISO timestamp> <JSON>` line per event. **The log is the only contract between a
render and anything watching it.** When the pipeline returns, the CLI writes the
`run:end` record with the output paths.

**The pipeline loop** (`src/pipeline/run.ts`) is one pass per stage, in the order
`topoSort(allStages())` gives (`src/pipeline/topo.ts`, from each stage's own
`upstream`). For each stage: `resolveChain()` (`src/pipeline/resolve.ts`) turns the
profile's `route` into runners with params already parsed and hashed; `stage.plan()`
derives work units from the upstream artifacts; each unit's identity is checked with
`isFresh()` and reused if fresh; what remains runs under `governor.lease()`, and every
result is persisted the moment it arrives (`src/pipeline/persist.ts` → `manifest.put`,
`linkRunArtifact`). Units a provider fails are carried to the next provider in the chain
**as a second pass**, never inline — swapping models per unit is forbidden by the memory
budget (ADR 0004). When units remain that nobody could produce, the run stops; downstream
has nothing coherent to plan from. Stages run strictly sequentially.

**Providers, and what they spawn.** A provider's `run()` takes the whole batch and
yields per unit (`src/core/provider.ts`). The MLX providers (`mlx/kokoro`,
`mlx/whisper-small`, `mlx/flux2-klein`) call `streamJsonl()` in `src/core/sidecar.ts`,
which spawns `sidecars/.venv/bin/python -I sidecars/mlx_<x>.py` **once per batch**,
writes one JSON job per line to stdin, and yields `ready` / `result` / `fatal` events
from stdout. `sidecars/_proto.py` rebinds Python's `sys.stdout` to stderr at import so a
library's `print()` cannot corrupt the protocol; stderr lines come back as
`stage:note` events, which is the "thinking" the run card shows. The Ollama providers
(`ollama/qwen`, `ollama/qwen-beats`) talk HTTP to `127.0.0.1:11434` (the brain model:
to a Colab T4 while it is up, `src/shared/brain.ts`) via
`src/shared/ollama.ts`; Ollama is a daemon this repo does not own. `ffmpeg/kenburns`
runs ffmpeg through `runOrThrow()` in the same `sidecar.ts`. **Nothing outside
`src/core/` spawns a subprocess**; `src/core/children.ts` tracks every child and kills
them on SIGTERM so a stopped render does not leave FLUX processes holding GPU memory.

**Back to the browser.** A `run` message in the conversation holds only a `runId`.
`RunTurn` in `ui/src/components/chat-turn.tsx` subscribes with `useRun()`
(`ui/src/lib/use-run.ts`, an `EventSource`), refetching `GET /api/runs/:id` on every
event so there is exactly one implementation of "what does this run look like" — the
server's. `useFrames()` polls `GET /api/runs/:id/frames` every four seconds while the
run is going, because `RunEvent` carries unit ids, not paths. The finished mp4 is
served by `GET /api/file?path=…`, which refuses anything outside `artifacts/`.
A director turn's message holds a `turnId`: `TurnStream` (`ui/src/components/turn-stream.tsx`)
reads `GET /api/turns/:id/events` (`src/api/turns-route.ts`), live from
`src/api/director-turns.ts` while it runs and replayed from `tool_calls` after;
`src/api/turn-events.ts` turns a row into events for both, and writes the rows.

A note on the chat's defaults, read from the code: `hybrid-fast` routes `script` to
`[ollama/qwen, fixture]`. The `fixture` fallback reads `<fixtureDir>/script.txt`, and a
fixture directory written from a typed topic has no `script.txt`. So in practice a chat
render needs Ollama up; if it is down the fallback fails with "fixture script
unreadable". *(Inferred from `profiles/hybrid-fast.yaml` and
`src/providers/script/fixture.ts`; not exercised.)*

---

## 2. Stage by stage: what goes in, what comes out

This is about **data**, not the DAG shape. The DAG itself is generated from the registry
and lives in `docs/01-architecture.md` between the `BEGIN GENERATED` markers; it cannot
drift from the code and is not repeated here. Provider names below are what
`profiles/hybrid-fast.yaml` — the chat's default — routes to; the first in each chain
is what normally runs.

```mermaid
flowchart TD
    R["run request<br/>topic, targetMinutes, sources, language, canvas, edits"]
    SC["script<br/>in: topic, minutes, sources<br/>out: title, body<br/>ollama/qwen then fixture"]
    BE["beats<br/>in: body<br/>out: beats with text and imagePrompt<br/>ollama/qwen-beats then naive"]
    TT["tts, one unit per beat<br/>in: text<br/>out: audioPath, durationMs, sampleRate<br/>mlx/kokoro then mock/tts"]
    ST["stt, one unit per beat<br/>in: audioPath, text, durationMs<br/>out: words with startMs endMs<br/>mlx/whisper-small then mock/stt"]
    IM["image, one unit per beat<br/>in: prompt, width, height<br/>out: imagePath, width, height<br/>hybrid/photo-or-generate"]
    LF["local/folder<br/>a supplied photo"]
    FX["mlx/flux2-klein<br/>a generated still, heavy 6.5 GB"]
    CO["compose, PURE, no provider<br/>in: canvas, beats with audio image words, assets, edits<br/>out: Timeline JSON"]
    RE["render<br/>in: Timeline<br/>out: videoPath, durationMs, bytes<br/>ffmpeg/kenburns"]
    V["artifacts/project/render/ffmpeg-kenburns/render-0000-hash.mp4"]

    R --> SC --> BE
    BE --> TT --> ST
    BE --> IM
    IM -.->|delegates by id via ctx.providersFor| LF
    IM -.->|delegates by id via ctx.providersFor| FX
    BE --> CO
    TT --> CO
    ST --> CO
    IM --> CO
    CO --> RE --> V
```

What it buys: every arrow is an artifact row plus files on disk, never an object in
memory. That is what lets a run die at `compose` and restart in 1.2 s with all 16 TTS
and STT artifacts reused (`docs/03-pipeline.md`), and what lets `avs redo image` re-run
one stage against frozen input.

- **script** (`src/stages/script/`) is the root: its one unit's input is the run
  request itself. `ollama/qwen` runs the only "agentic" loop in the repo — outline,
  section, critique, revise, grounded revise — as a plain loop inside the provider
  (ADR 0013), recording every exchange through `ctx.recordLlm()` into `llm_calls`.
  `sources` is part of the unit's input, so editing the notes regenerates only the
  script.
- **beats** splits the body into sentences deterministically (`split.ts`) — the model
  is *not* allowed to choose boundaries, because resume matches units by id and a
  wobbling split would re-run every downstream stage — and asks qwen for an
  `imagePrompt` per sentence. `naive` is the no-model fallback.
- **tts**, **stt** and **image** each fan out to one unit per beat, `tts-0007`,
  `stt-0007`, `image-0007`. STT is alignment, not transcription: the words are known,
  Whisper says *where* they land, which is what caption cues and pacing key off.
- **image** is routed to `hybrid/photo-or-generate`, a *policy provider*: it partitions
  the batch once and runs each half as a single batch through a sibling it resolves
  **by id**, never by import (ADR 0004, ADR 0005). With images attached to the run
  (`useAll`, set by the brief) every one is used across the beats and only the extra
  images asked for are generated; otherwise beats are matched by embedding similarity
  and the rest generated. `mlx/flux2-klein` draws the generated ones (ADR 0037), and `ollama/qwen3-vl` looks at each (ADR 0036).
- **compose** is the one **pure** stage (`pure: true`, supplies its own `run()`,
  ADR 0005). `buildTimeline()` in `src/stages/compose/build.ts` walks one cursor
  through the beats, placing each shot where its narration lands, applying the folded
  edits *inside* the fold, and emits a `Timeline` (`src/core/timeline.ts`): canvas,
  segments, shots with Ken Burns rects, word-level caption cues, audio tracks, an
  asset map with paths relative to `artifacts/<project>/`. It is validated strictly;
  a field a renderer would not understand is an error, not something to tolerate.
- **render** consumes only the Timeline. `ffmpeg/kenburns` builds an ASS caption file
  and one ffmpeg command. It knows nothing about the models that made its inputs,
  which is the renderer seam.
- **video** and **upscale** have schemas in `src/stages/` but no `stage.ts`, are not in
  the generated registry, and are routed to `none` in every profile. `none` is a legal
  terminal: the video ships without them (ADR 0014).

The only stage that is pure is `compose`. Every other stage has at least one real
provider and one `mock/*` provider, which is what lets `--profile mock` prove the whole
pipeline in seconds with no weights on disk.

---

## 3. The edit flow: the second thing a person does

```
"make shot 2 seven seconds"
   → routeIntent → parseInstruction      src/shared/intent.ts, src/shared/edit-parse.ts
   → EditOp { op: retime, shot: shot-0001, seconds: 7 }
   → checkOp                              src/shared/edit-check.ts
   → staged: a node in edit_nodes        src/api/chat.ts → src/core/edit-store.ts
"render it"
   → submitEdit                           src/api/submit-edit.ts
   → pathToNode + foldLog → Edits         src/api/edit-graph.ts, src/core/edits.ts
   → avs redo compose --edits edits.json  src/api/render-command.ts, src/cli/redo-command.ts
   → compose recomputed, render recomputed, everything else reused
```

**Parsing is deterministic and runs first.** `parseInstruction()` handles anything that
names a shot number plus a parseable change: `retime` (absolute seconds; "two seconds
longer" is resolved against the shot's real duration *before* it becomes an op), `cut`,
`motion` from a fixed preset table, `level` in dB or `louder`/`quieter`, and `caption`
with both words quoted. It returns `undefined` rather than a guess; the chat answers
`needs-model` and says what would have worked. Numbers and quoted strings are exactly
where a 7B model is weakest and a pattern is exact.

**An impossible edit is refused when typed, not when it renders.** `checkOp()` answers
with a stable code a UI can branch on — `no-such-shot`, `shorter-than-narration`
(the IR's `AudioTrack` has no out-point, so speech cannot be trimmed),
`would-empty-video` — before anything is written. Nothing unapplicable ever enters the
history.

**Staging writes a node, not a draft.** `chat.ts` writes each op to `edit_nodes`
(`src/core/db/edits-schema.ts`) with `id = hashJson({ parent, op })`, `rootRunId`, the
instruction as typed, and `evidence: "deterministic"` — recorded now so that once a
model tier exists, "a regex read this" and "a 7B guessed this" are distinguishable in
a bad video. The reply carries the new `head`, and the thread now stands on it. Staging
is allowed while a render is going; only rendering is refused when busy.

**Rendering is requested by node.** `submitEdit()` refuses to accept a folded document
from the client: it walks `pathToNode()` to the root, folds the ops with `foldLog()`
into the `Edits` document, writes it to `runs/<id>/edits.json`, and spawns
`avs redo compose --from-run <root> --run-id <id> --edits <path>` detached, exactly as
a fresh run is spawned. `redoCommand` replays the original run's recorded request from
the `runs` table and forces `compose`. The folded edits reach the pipeline as
`ctx.request.edits`, which `compose.plan()` includes in its unit input — so the
`inputHash` changes, the Timeline is recomputed, and `render` goes stale on its own.
Script, beats, every TTS, STT and image unit are fresh and reused.

**Undo moves the head; branching is free.** `undo` answers with the node's parent as
the new head. Nothing is deleted. Two different ops from one parent are simply two
children, which `GET /api/runs/:id/edits/graph` reports as a branch point.

```mermaid
flowchart LR
    ROOT["original render<br/>edits = empty"]
    A["A: retime shot 2 to 9s<br/>id = hash A"]
    B["B: cut shot 4<br/>id = hash A plus B"]
    C["C: shot 4 zoom in<br/>id = hash A plus C"]
    ROOT --> A
    A --> B
    A --> C
    B -.->|undo moves the head back to A, nothing is deleted| A
```

What it buys: `foldLog()` is canonical, so two routes to the same state produce the same
`Edits` object, the same compose `inputHash`, and the same artifact rows. Stepping back
to a state that has been rendered is a cache hit for the same reason resume is. The
edit history and the artifact manifest are two tables using one idea.

What an edit costs today: compose plus render. Render is still one unit, so an edit
re-encodes the whole video; the composer says so rather than promising seconds.

---

## 4. Why a re-run is cheap

Everything above rests on one function, `artifactId()` in `src/core/manifest.ts`:

```
artifactId = hashJson({ projectId, formatId, stage, unitId,
                        inputHash, providerId, providerVersion, paramsHash, seed })
```

- `inputHash` is `hashJson(unit.input)`, built by `unit()` in `src/core/stage.ts` so
  every stage hashes identically. Because a stage's input *contains* the upstream data
  (the script body, the audio path and duration, the word timings), a change upstream
  changes the hash downstream. `parents` records the upstream artifact ids for lineage,
  but freshness needs no cascade bookkeeping — it is Merkle-style by construction, and
  **there is no invalidation code anywhere in the repo, by design**.
- `paramsHash` is `hashJson()` of the provider's parsed params block, computed in
  `bind()` in `src/pipeline/resolve.ts`. `avs redo image --set
  providers.mlx/flux2-klein.steps=6` invalidates exactly the image units and nothing else.
- `hashJson` (`src/core/hash.ts`) canonicalises: keys sorted, `undefined` dropped,
  non-finite numbers rejected. Two params blocks that differ only in authoring order hash
  the same.
- `isFresh()` demands a stored **ok** row whose **files all still exist**. A recorded
  error is history, not a cache hit; a row whose files were deleted once reported
  "14 reused" while producing nothing.

**`meta.version` must be bumped when a provider's behaviour changes.** Params cover
params; only the version covers logic. `hybrid/photo-or-generate` learnt this at 1.1.0:
a reuse penalty changed *which* image a beat got, nothing in the identity changed, and a
run after the fix happily reused images chosen before it. The sanctioned way to change
what a provider produces is to change its version.

**The trace is the manifest** (ADR 0010). There is no separate trace file. `artifacts`
serves caching, resume and debugging at once; `run_artifacts` records what a run *used*
including what it reused; `stage_runs` records planned/reused/produced/failed per stage
with an explicit `seq`; `runs` records what was *asked for* — topic, sources, profile,
format, seed, fixture dir and folded edits — which is what makes `avs redo` able to
replay a run at all; `llm_calls` records every prompt and response. The rule that keeps
it honest: if it is not a column, it is not recorded, and because resume reads the same
rows, a drifted trace would break resume rather than drift silently.

`runs/<id>/` is scratch and disposable. `artifacts/` — the manifest and the
content-addressed files, keyed by stage and producing provider — is the durable store,
shared across runs of a project.

---

## 5. The constraints that shaped all of it

**11 GB, and one heavy model at a time.** `src/core/governor.ts` is 16 GB total minus
5 GB reserved for macOS, Bun, ffmpeg and headroom. A provider whose `ramGB` exceeds that
is refused outright with the budget in the message. Providers marked `heavy` —
every provider that runs the brain (`src/core/brain-model.ts`) at 11 GB, `mlx/flux2-klein` at 6.5 GB, `ollama/qwen3-vl` at 7.5 GB — are
serialised behind a promise chain; light ones run freely. `load` runs before the batch
and `unload` *always* runs after, including on failure, because a model outliving its
lease is the exact failure the class exists to prevent. Ollama providers' `unload()`
sends `keep_alive: 0`, put off while the next lease holds the same model (ADR 0045), and every Ollama call carries a two-minute `keep_alive` so a
killed process that never reaches `unload()` still gives the memory back.

This is why the pipeline **batches by model, not by scene** (ADR 0004): transcribe
everything, unload, generate every image, unload. Per-scene iteration would swap models
180 times per video. It is also why a sidecar is spawned once per batch (ADR 0002):
process alive equals lease held.

**The Governor is per-process.** `runPipeline()` constructs `new Governor()`. Three
`avs run` processes each believe they are alone; three FLUX sidecars on 16 GB is swap
thrash with all three stalled at 0% CPU. Nothing below the API can prevent that, which
is why `replyTo()` refuses `generate` and `render` while `live.list()` shows a run in
progress — **one render at a time is a rule enforced by the chat, not the kernel** — and
why `CLAUDE.md` tells you to check `ps` before starting one from the CLI.

**Fanless.** Long GPU batches throttle. The code does not yet pace for it: thermal
polling is listed as owed in `docs/06-build-order.md`, and `governor.ts` says so in its
header. The practical consequences are in `CLAUDE.md`: a render that seems stalled is
more often throttled than hung, and `ps` lies about MLX memory — use `footprint`.

**No local generative video** (ADR 0014). A 22B video model does not fit in 16 GB and no
quantisation changes that; fifteen minutes of local text-to-video is roughly 28 hours
against roughly 27 minutes for the same fifteen minutes as stills. The genre is stills
over narration anyway. So the product is images plus Ken Burns, `video` routes to
`none`, and a paid API for hero shots would be a profile change rather than a rewrite.

**No agent framework** (ADR 0013). Every stage's inputs and outputs are known ahead of
time; a framework would replace the typed `Stage`/`Provider` contracts with its own and
content-addressed resume with graph-state replay, which is strictly worse for a
40-minute render that has to resume after a crash. The one place runtime decision-making
exists — the script's outline/critique/revise loop — is a plain loop inside a provider.

---

## 6. Where to change what

Nothing in this table touches `src/core/` or `src/pipeline/`. If your change does,
something has leaked; say so rather than widening core.

| I want to… | The seam | What to run / edit |
|---|---|---|
| add a model behind an existing stage | `Provider<K>` — `src/providers/<stage>/` | `bun run gen:provider --stage <kind> --id <backend>/<model>`, fill in `run()`, add the id to a profile's `route` |
| add a pipeline step | `Stage<K>` — `src/stages/<kind>/` | `bun run gen:stage --kind <name> --upstream a,b [--pure]`, write `plan()`, give it a provider, route it |
| change which model serves a stage, or its settings | profile — data, not code | edit or add `profiles/<id>.yaml`; one run: `avs redo <stage> --from-run <id> --set providers.<id>.<key>=<v>` |
| add an output shape | format — data, not code | add `formats/<id>.yaml`; nothing to register |
| add a renderer | `Timeline` IR — `src/core/timeline.ts` | `gen:provider --stage render`; consume only the Timeline |
| add an edit verb | `EditOp` in `src/core/edits.ts` | extend the union, `foldLog`, `buildTimeline`, `parseInstruction`, `checkOp`, `describeOp` — a verb the IR cannot honour must not be offered |
| teach the chat a new intent | `src/shared/intent.ts` → `src/api/chat-reply.ts` | a pattern and an `Intent` kind; a `ChatMessage` kind; a case in `chat.ts`; a card in `ui/src/components/chat-turn.tsx`; a line in `test/shared/intent.test.ts` |
| add a UI surface | `ui/src/pages/`, hash-routed in `ui/src/App.tsx` | read via `GET /api/runs/:id`, `/events`, `/frames`, `/timeline`; never a copy of pipeline state |
| record a new fact about a run | the manifest — `src/core/db/schema.ts` | add a column (ADR 0010: if it is not a column, it is not recorded), `bun run db:generate` |
| disagree with a decision | `docs/adr/` | write a superseding ADR; do not edit the old one |

After any generator: `bun run gen:registry` rebuilds `src/generated/registry.ts`
(never hand-edit it), `gen:docs` the provider table, `gen:diagram` the DAG. All three are
`--check` gates in `bun run check`.

---

## Where the docs and the code disagree today

The code wins. These are the places a reader of `docs/` would be misled, as of the
commit this was written against.

- `docs/11-chat.md` says the conversation lives in `localStorage` and lists "threads as
  a table" as not built. Both are out of date: threads and messages are server-side
  tables (`src/core/db/chat-schema.ts`, `src/core/thread-store.ts`), and the browser
  keeps only the open thread's id. The `#/history` route it lists no longer exists
  (`ui/src/App.tsx` routes `#/`, `#/runs/:id/edit`, and everything else to the status
  page).
- `docs/10-editing.md` says `JsonSchema` cannot express `enum`. It can now
  (`src/shared/ollama.ts`); `docs/11-chat.md` has the current statement. `anyOf` is
  still absent.
- `docs/01-architecture.md` says the Governor checks Ollama's `/api/ps` before a heavy
  MLX lease and polls `pmset -g therm`. `src/core/governor.ts` does neither; it is a
  plain mutex with load/unload hooks. The only caller of `/api/ps` is `avs doctor`.
  Ollama residency is handled by the providers' `unload()` plus the per-call
  `keep_alive`, not by the Governor. `docs/03-pipeline.md` and `docs/06-build-order.md`
  both say thermal pacing is not built, but also say "no Ollama provider exists yet to
  need keep_alive", which is stale — two exist.
- `docs/01-architecture.md`, `docs/05-extending.md` and ADR 0012 describe the
  Remotion-to-HyperFrames renderer swap as having validated the Timeline seam. No
  `render/hyperframes` provider is registered, `compositions/` is empty, and
  `src/shared/composition.ts` says in its own header that no second renderer has ever
  existed. `docs/06-build-order.md` lists it as still owed.
- `AGENTS.md` opens with "Status: Phase 0, not yet implemented". `docs/06-build-order.md`
  records the Phase 0 gate as met and Phase 2 as done.
- `docs/00-overview.md`'s mental model draws a `music` stage. None exists.

---

## Not built yet

Stated here so that nothing above is read as more than it is. None of these appears in
a diagram in this document.

- **A model tier for the chat.** Anything the deterministic parser cannot handle —
  "make it punchier" — is answered `needs-model` with a hint. The capability question
  is now ANSWERED and the answer reversed twice: a 7B scored 30%, then 15%, then 85%
  usable on the same twenty utterances, with only the instruction changing
  (`docs/experiments.md`). So the model tier is viable and the instruction, not the
  model, is the thing to get right. What is missing is the agent runtime that calls it.
- **The agent seam.** `core/prompt.ts` and `core/agent-pack.ts` exist and two packs are
  live (`agents/narrator`, `agents/shot-designer`), with their hashes reaching
  `artifactId` through `Provider.identity()`. What does not exist yet is the Agent class
  itself, the orchestration loop, the tool surface, the trace tables or the per-agent
  eval harness. See `docs/plans/01-agents.md`; ADR 0016 is drafted there and not yet on
  disk as an ADR.
- **Per-shot render units.** An edit re-encodes the whole video.
- **Thermal pacing** in the Governor, and budget accounting across concurrent light
  leases.
- **`upscale`, `video` and `music` stages**; `avs compare`; `bench`.
- **A producer of Timeline IR v2.** The IR exists (ADR 0017: base track plus
  overlays, text/solid/video/block elements, transitions, caption styles, audio
  in/out-points, linked source audio), `ffmpeg/kenburns` refuses it by name and the
  browser draws all of it but video and blocks. Nothing emits it yet: compose still
  emits v1 for every film, which is what keeps every existing artifact a cache hit.
- **Editing narration text.** `BeatsOut` is read by four `plan()` calls; change the
  script through `sources.md` and re-run instead.

---

## Further reading

`docs/01-architecture.md` the seams and the generated DAG · `docs/03-pipeline.md` the
loop in detail · `docs/02-providers.md` the model seam and the generated inventory ·
`docs/10-editing.md` the edit vocabulary · `docs/11-chat.md` the chat ·
`docs/plans/01-agents.md` and `docs/plans/02-animation.md` what is next ·
`docs/adr/` — 0002 sidecars, 0004 batch-by-model, 0005 Timeline IR, 0010 the trace is
the manifest, 0013 no agent framework, 0014 no generative video.
