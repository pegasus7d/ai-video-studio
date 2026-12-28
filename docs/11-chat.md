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
minutes and the brain, which wants all of an 11 GB budget, will not fit beside it. A model-backed
router would be unavailable for most of the time anyone is looking at the screen.

Measured on a 44-utterance corpus (`test/shared/intent.test.ts`): **36/36 routable
utterances, with the 8 deliberately vague ones correctly refused.** The caveat is in
the test header and worth repeating — it is a corpus written by the same person who
wrote the patterns, so it shows the router handles what was expected, not what people
will type.

`src/api/chat-reply.ts` turns an intent into a message. It is pure — no spawning, no
database, no model — so the decision is testable without a render.

---

## What it understands

| You type | What happens |
|---|---|
| `make a video about X` | a run starts, with your notes as grounding |
| `make shot 2 seven seconds` | staged — an absolute duration, not a delta |
| `cut shot 4` | staged; the narration goes with it |
| `shot 6 zoom in` | staged, from a fixed preset table |
| `shot 2 quieter` | staged, in dB |
| `in shot 2 change "a" to "b"` | staged, guarded by what the word is now |
| `render it` | renders from where the thread stands |
| `undo` | steps back one edit; nothing is deleted |
| `show me the frames` | the grid, live if the run is going |
| `use 1 take`, `turn on upscale`, `use kokoro for the voice` | the thread's recipe changes (ADR 0045); the next film made here uses it |
| `add another finish step`, `add a finish step after video`, `remove the second finish step`, `rename finish 2 to Sharper` | a step is added, removed or named (ADR 0049); `finish 2`, `the second finish` and the name it was given all mean it |
| `add the upscale workflow after video`, `add a second video step that uses the upscale workflow` | a ComfyUI workflow becomes a step there, found by the words in its file's name; refused in words where it does not fit (ADR 0049) |
| `save this as one-take`, `use the one-take recipe` | the recipe is written to `recipes/`, or the thread stands on a saved one |
| `make it punchier` | the `editor` agent proposes typed edits, or asks one question; its steps show as it works |
| `why did it fail` / `fix it` | the reason in one line, and the change that fixes it |

## The pipeline beside it

The right half of the page is the open thread's recipe as a graph (ADR 0045): a node a stage,
lit by the run, a wire an input. A click opens a node: its tool and settings, which can be
changed there, and what it made. Settings are in plain words with a line of help, and the real key is under "show details". A small + under a card adds another step like it, or a ComfyUI workflow dropped in as a step of its own; an added step can be duplicated, removed and named (ADR 0049). There is no log on the page: when a film fails, the run's
card says in one line what went wrong and offers the fix, and `fix it` makes it. A change made by hand is a message in
the thread like one made by words, so each side shows the other's at once. Above three Colab
units a film waits for a yes.

---

The panel's **Episode** tab is an episode instead of a film (ADR 0056): each scene and the join are its steps, and a scene opens on its shots.
The chat changes the same plan; its words are in [08-running.md](08-running.md#an-episode-scene-by-scene-adr-0056).

## Why messages are live

A message carries a **reference**, never a copy of pipeline state. A `run` message
holds a `runId` and nothing else, and the card inside it subscribes.

That is what makes a stream work for something that takes fifteen minutes: the
message you posted at the start is still telling you the truth at the end — frames
landing one tile at a time, one plain line saying what is being made and how long is left ("Painting shot 2 of 4 · about 12 min
left"), the video appearing in place. A snapshot would be stale three messages later and nobody would
trust the scrollback again.

Threads and messages are two tables (`core/db/chat-schema.ts`). The browser remembers only which thread is open.

A **director turn** is the same idea (plan 07 S10). Its message holds a `turnId`;
`TurnStream` (`ui/src/components/turn-stream.tsx`) subscribes to
`GET /api/turns/:id/events` and shows each tool call as a row the moment the model has
chosen it — what it is for, the model's one-sentence `why` when the profile asks for one,
and, opened, its arguments and result. A refusal stays on screen with its code and the
next attempt sits beneath it; a call that starts a run embeds the ordinary run card.
Events are named per AG-UI (`RUN_STARTED`, `REASONING_MESSAGE_CONTENT`,
`TOOL_CALL_START/ARGS/END/RESULT`, `CUSTOM` run, `RUN_FINISHED`). Live, they come from
memory; after a reload or a restart they are **replayed from `tool_calls`** by the same
function, so the scrollback shows the turn the person watched — the turn's answer is a
`reply` row for exactly that reason. `GET /api/turns/:id` still serves the raw rows,
which `TurnTrace` reads under a staged card.

## The start page

It offers both halves: make (a 3D reel, a talking scene) and edit (join, trim, reorder).
A chip writes a sentence in the box and never sends it, because some cost GPU time; "Join
my videos" opens the file picker. With clips attached and nothing typed, the chips are
edits to try. All of it is `ui/src/components/starters.tsx`: a chip goes there only when
the sentence it writes works.

## What the sentence says

The whole brief is read from the one text box, deterministically, with no model
(`shared/intent.ts`):

| Said | Read as |
|---|---|
| `make a video about X` | topic X, stills, the caller's default length |
| `make an **animated** video about X` | the browser renderer instead of ffmpeg |
| `make a **3D** / **cartoon** reel about X`, or `an **animated** reel about X` with pictures attached | a film painted whole by MiniMax H3 (`shared/painted-intent.ts`, ADR 0043): profile `animated-3d`, 9:16 at 24 fps, small previews. The reply says who is in it, where, and the time |
| `make a **talking scene** about X` (or a dialogue / conversation film) | Juno and Pim talk to each other, one shot a line (ADR 0044): profile `dialogue-3d`. Not with your own pictures yet: they have no voice |
| `...**in full quality**` on such a film | its finals too, at 480x832 |
| on a film that can animate a still (no shipped profile can: the reply says so): `make a **fully animated** video about X` / `..., **animate everything**` / `... **with no animation**` / `... and **animate the opening**` | the animate level `all` / `all` / `off` / `hero` (ADR 0027); the clause is the brief's, not the topic's. The reply and the run card say the level and its estimated extra time |
| `animate shot 3` / `don't animate shot 3` / `animate the opening` / `animate everything` / `no animation` (with a run) | `animate` ops, staged like any edit: one shot, the first shot, or every shot on or off; rendering them makes only the new clips |
| `make a **10 second** reel about X` | 0.17 minutes; `reel` and `short` imply 30s |
| `...**with three images**` | three beats, so three images |
| `make a **YouTube Short** / **reel** / **tiktok** / **vertical** / **portrait** / **9:16** video / an **instagram story** about X` | format `short`, 1080×1920 |
| `make a **landscape** / **16:9** / **youtube video** about X`, or no shape word | format `long`, 1920×1080 |
| `make a video about X **in 9:16**` / `..., landscape` | the trailing shape clause is the brief's, not the topic's |
| `make a **vertical landscape** video about X` | the words contradict: qwen picks, once (`shapeByModel`) |
| `join these with a crossfade`, or anything, with clips attached | the clips, joined: see Attachments |
| `make it vertical` / `turn it into a reel` / `make it 16:9` (with a run) | a new run of the same topic, length, profile and notes in the other shape; joined clips keep their edits |

The shape (`shared/shape-intent.ts`): an orientation word beats a platform word ("a
landscape short" is landscape); an explicit `format` in the request beats both. The
reply names the shape it chose — "making “X” · 9:16 vertical — say “make it landscape”
to change" — so a wrong reading costs one message, not a render. A reshape is a fresh
run, not an edit: the canvas is a run input and every picture is redrawn for it; staged
edits and an asked image count do not carry over.

Everything but the subject is read from the words BEFORE it, or from a trailing clause.
"a video about the history of animation" is a film about animation made of stills, and
"the three gorges dam" is a subject, not a request for three images.

Why it is in the sentence and not in a settings panel: fourteen images is nineteen
minutes of FLUX, and the shortest path to seeing whether a change worked is asking for
three.

## Attachments

A paperclip, or a file dropped on the composer. Images, audio (stored, not yet used) and
video. They belong to the CONVERSATION — the `uploads` table records what was
attached and when — and are consumed by the message that sends them, so a run takes the
files ITS message carried and the chips move out of the composer and into the sent
message. A message that starts nothing gives them back: any refusal or question, a
director's included, puts the files in the composer again (`giveBack` in `api/chat.ts`).

**Video attached to a message, with no film yet, IS the film (ADR 0023),** whatever the
verb: "join these", "make a vertical video from these two clips" and no words at all start
a `footage` run (`api/footage-ask.ts`, `api/footage-run.ts`). The clips play in the order
the words give, else as attached (`video/order.txt` in the run's fixture). The first clip
picks the canvas unless the words do, and the frame rate is the clips' own when they
agree on one (`atClipRate`); the others are fitted into it, never stretched. Clips and
pictures together are asked about, once. A clip sent to a film that already exists is
refused: it cannot be added yet.

What else the message says is read without a model first (`shared/clip-intent.ts`): a
clause counts only when every word in it is understood. A transition at the joins
("with a crossfade", "slow", "0.3 second"), background music ("add background music", "quieter", "tense") and a length for the whole film ("trim to 20
seconds") go into the first render. Anything else waits for the film; the run card shows it as `next:`.
Once the film is made (`editWhenMade`), what the words settle now that the clips are measured ("trim the dead air",
"let Pim's voice start just before the cut") is staged one edit at a time and **rendered at once**, as a second run:
an edit that cannot be done is said and does not stop the others. Only the clauses nobody could read go to the cutter,
on the film that gives. It waits in memory, so a server restart mid-render forgets it.

The chat stands on its last FILM (`api/standing.ts`): a render that was stopped or failed changes nothing, so "render"
said again renders the same staged edit. A run whose process ends before it wrote a line says why at once (`api/start-child.ts`).

"Trim the dead air", "cut the pauses" and "remove silences" are one request: the ends of each clip, and every pause over
0.6 s between two words, cut to 0.25 s with a 0.12 s crossfade. Said of the start or the end, only that goes. The words
say where a pause is and the sound says where it starts (`voicedSpans`), for a transcript's edges are up to 0.4 s off.
A sound that is no word, between two words, goes with the pause. A clip cut this way is in pieces in the film and is
still one clip to a person: it moves, and is trimmed to a length, whole.

A turn of the editing model always ends: one answer may take 3 minutes, the model's loading included, and then the turn
says in one line that nothing was changed. `/threads/:id/messages` carries how each turn `ended`, and its `reason`.

The filename is load-bearing: the image stage matches a beat to a photograph by the
words in the filename, so `peter-parker.jpg` is the whole reason a beat about Peter
gets that face. Attached images also beat the profile's own directory, which is what
made an uploaded face actually appear in a video.

Images attached to the message ARE the film. Every one is used and none is generated:
they are spread across the beats in story order (embeddings order them, never reject
them), held across neighbouring beats with a different move when there are fewer images
than beats, and several to a beat — one shot each, voice and captions unmoved — when
there are more. Only a count above what was attached generates: five attached and "with
8 images" generates three. The reply says it — `using your 5 images, generating 0` — and
so does the image stage's note. "using these images", "with the photos I uploaded" and
the like are dropped from the topic.

**Joined clips are captioned with the words heard in them** (`src/shared/clip-said.ts`), where the edits put
them: "join these with captions", or "add captions" later. A clip that already shows its own words in the
picture (`ingest` reads six frames) gets no second set, and the chat says why when nothing would be written.

**Captions are drawn only when asked for.** "with captions" in the request, or "add captions" /
"remove captions" about the finished film, is read without a model (`src/shared/caption-intent.ts`).
The second kind is the op `captions {show: on|off}`, rendered at once: only `compose` and `render`
run again. The film keeps its words either way (the checks and the edits read them); `render`
hands the renderer none when they are off. Text inside a joined clip is part of its picture and
stays. `scripts/check-captions.sh <on> <off> "<what it says>"` reads two renders and checks it.

**In a painted film the pictures are who and where (ADR 0043).** Each is a character or a
place, and the film needs at least one of both. The file's name is what it is called, so
`juno.jpg` is Juno and `play-park.jpg` the play park; `agents/series-reader` (qwen3-vl, on
this Mac) looks at each before the run starts and says which it is and what must stay the
same. That becomes the run's own `series.yaml` in its fixture, beside `quality.txt`, so a redo
uses the same. When a character or a place is missing, or two files share a name, nothing
starts: the reply says what to attach, and the files go back into the composer. With no
pictures the film is about the profile's own series. The pictures are sent to the Colab
VM. A shot shows two characters at most. Reading takes about 35 s a picture, and the chat says so
while it waits, also after a reload (`ui/src/lib/waiting.ts`); `avs chat` lists a message with no
reply as a problem.

**Your own narration, in any language (ADR 0032).** Put it after the topic, quoted after
`narration`, `script` or `voice-over` — `make a hindi reel about tiny ants with this
narration: "एक चींटी पहाड़ नहीं हिला सकती। …"` — or, in Devanagari, simply after a colon.
It is spoken word for word, one sentence a shot; no script is written and qwen only writes
the English picture prompts. "hindi" or "हिंदी" before the topic makes the run Hindi, and
so does a Devanagari narration on its own: Maya 2 speaks it, or Kokoro's
`hf_alpha` where Maya cannot run; whisper times it, and the captions show your words in Noto Sans Devanagari.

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

**A question instead of a guess.** Where an instruction could mean two things, the agent asks. A wrong guess costs a render.

---

## The surfaces

```
#/          the chat
#/runs      the status page, for a render started from the CLI
#/runs/:id/edit   the editor, reachable from a finished run
```

```bash
bun run ui     # http://127.0.0.1:4321; builds the page first when it is out of date
```

Bound to `127.0.0.1`: starting a render is a ten-to-thirty-minute GPU job and nothing
authenticates.

---

## Not built

- **Contact sheets in the chat.** The film-check card names every rule it did not run
  (`not run: …`), so a clean card is not read as a full one; `look_film`'s sheets
  (`artifacts/look/<run>/`) are files, not shown in the card.
- **Continuing a clip** from the chat. `scripts/h3.sh` does it by hand (`docs/08-running.md`).
- **Per-shot render units.** An edit re-encodes the whole video, and the composer says so.
