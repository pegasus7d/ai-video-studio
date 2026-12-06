# 11 — The chat

*Read this to understand the surface the product is used through.*

Everything happens in one box. Type a topic and it generates; type an edit and it
stages; say render and it renders. There is no second control, because anything that
duplicated the box would be a second way to do one thing.

---

## One utterance, one message

```
you type  →  routeIntent  →  replyTo  →  a message in the stream
             (no model)      (decides)    (renders for what it is)
```

`src/shared/intent.ts` classifies with **no model at all**. That is not an
optimisation, it is the constraint: a render holds FLUX's 6.5 GB for ten to thirty
minutes and qwen's 4.8 GB will not fit beside it in an 11 GB budget. A model-backed
router would be unavailable for most of the time anyone is looking at the screen.

Measured on a 44-utterance corpus (`test/shared/intent.test.ts`): **36/36 routable
utterances, with the 8 deliberately vague ones correctly refused.** The caveat is in
the test header and worth repeating — it is a corpus written by the same person who
wrote the patterns, so it shows the router handles what was expected, not what people
will type.

`src/api/chat-reply.ts` turns an intent into a message. It is pure — no spawning, no
database, no model — so the decision is testable without a render.

---

## What it understands today

| You type | What happens |
|---|---|
| `make a video about X` | a run starts, with your notes as grounding |
| `make shot 2 seven seconds` | staged — an absolute duration, not a delta |
| `cut shot 4` | staged; the narration goes with it |
| `shot 6 zoom in` | staged, from a fixed preset table |
| `shot 2 quieter` | staged; `AudioTrack.gainDb` already existed |
| `in shot 2 change "a" to "b"` | staged, guarded by what the word is now |
| `render it` | renders from where the thread stands |
| `undo` | steps back one edit; nothing is deleted |
| `show me the frames` | the grid, live if the run is going |
| `make it punchier` | **refused honestly** — needs the model, which is not wired up |

Numbers past ten work, because the first instruction anyone typed was "twelve
seconds" and the table stopped at ten.

---

## Why messages are live

A message carries a **reference**, never a copy of pipeline state. A `run` message
holds a `runId` and nothing else, and the card inside it subscribes.

That is what makes a stream work for something that takes fifteen minutes: the
message you posted at the start is still telling you the truth at the end — frames
landing one tile at a time, stages folding to *"thought for 64.1s"*, the video
appearing in place. A snapshot would be stale three messages later and nobody would
trust the scrollback again.

It is also why the conversation can live in `localStorage`. The browser remembers the
**order things were said in**; everything they point at is rebuilt from the manifest
on reload. When a thread needs to outlive a cleared browser it becomes a table, and
the shape does not change, because it is already references.

---

## What it refuses, and why that is the feature

**One render at a time.** Three concurrent renders put this 16 GB machine into swap
with all three stalled at 0% CPU. The Governor is per-process, so nothing below the
API can prevent a second — only the chat can.

**Editing is allowed while a render runs.** Staging costs nothing; only rendering is
expensive. Getting that asymmetry right is most of what makes the box usable when a
render takes a quarter of an hour.

**An impossible edit is refused when typed**, not when it renders. `checkOp` answers
before a node is written, with a stable code a UI can branch on — `shorter-than-narration`,
`no-such-shot`, `would-empty-video`.

**A vague instruction says so**, and names something that would work. A wrong guess
costs a render and then a bisect to find which instruction caused it.

---

## The surfaces

```
#/          the chat
#/history   every run this machine has made
#/runs      the status page, for a render started from the CLI
#/runs/:id/edit   the editor, reachable from a finished run
```

```bash
bun run ui:build && bun run ui     # http://127.0.0.1:4321
```

Bound to `127.0.0.1`: starting a render is a ten-to-thirty-minute GPU job and nothing
authenticates.

---

## Not built

- **The model tier.** `make it punchier` has no handler. `JsonSchema` now has `enum`,
  so constrained output is unblocked; what is missing is the agent that uses it, and
  the decision about whether a 7B can do it well enough to be worth 6–22 s a turn.
- **Threads as a table.** One conversation per browser today.
- **Per-shot render units.** An edit still re-encodes the whole video, which is why
  the composer says so rather than promising seconds.
