# ai-video-studio

A video studio on your own Mac that you talk to. Say what you want in one sentence and it writes, voices, draws,
edits and renders the video. Give it your own clips and it joins and edits them the same way.

![Frames from Juno and Pim, painted by MiniMax H3](docs/images/h3-juno-and-pim.jpg)

*Frames from "Juno & Pim", a series made here. Machine-generated with MiniMax H3.*

Everything runs on the Mac except the animated shots, which are painted on a Google Colab GPU.

## What it makes

| You say | You get |
|---|---|
| `make a 30 second 3D reel about Juno jumping into the foam pit` | an **animated film**: every shot painted whole, with its sound, by MiniMax H3 |
| `make a talking scene about who jumps first` | **characters who talk to each other**, one speaker a shot, each in their own voice |
| the **Episode** tab, or `avs episode make <id>` | an **episode**: a plan of scenes, each made and checked on its own, then joined with intro and end screen |
| `make a video about how rain begins` | a **narrated film**: stills under a camera move, with a voice and music |
| `make a hindi reel about ants with this narration: "…"` | the same in Hindi, **speaking your words** exactly |
| `join these with a crossfade` (with clips attached) | your **own clips** as one film, ready to edit |

A film is 9:16 or 16:9, read from your words ("a YouTube Short", "landscape"), and can be made again in the other shape.
Captions are drawn only when you ask for them.

## Quick start

You need an Apple Silicon Mac, [Bun](https://bun.sh) 1.3 or later, [uv](https://docs.astral.sh/uv/) and [Ollama](https://ollama.com).

```bash
bun install
uv venv sidecars/.venv --python 3.12 && bun run sidecar:install     # voices, Whisper, FLUX
brew install ffmpeg-full                                            # plain ffmpeg cannot draw captions
bun run demo:mock                                                   # seconds, no models: proves the wiring
./start.sh                                                          # downloads the brain (17.5 GB) once, then opens the studio
```

The studio is at **http://127.0.0.1:4321**. `avs doctor --profile hybrid-fast` says what is still missing, and `--fetch` downloads it.
In this repo `avs` is `bun run src/cli/index.ts`; `bun link` makes it a command.

For animated films, once:

```bash
uv tool install google-colab-cli
colab sessions                        # opens the browser to sign in
```

The first shot sets the Colab machine up. It is quicker with the painter program already built, in
`models/colab/sdcpp-cuda-t4.tgz`; without it, the machine builds its own. More in [Running it](docs/08-running.md).

## The studio

![The start page](docs/images/ui-start.jpg)

One box does everything: a topic makes a film, an instruction edits it. A sentence is read by rules first, so the chat answers
while a film is being made. Only what the rules cannot read goes to the language model.

![A film being made, with the Workflow panel open](docs/images/ui-chat-workflow.jpg)

*A mock run: the pictures are supplied and no model runs.*

- **Under the film, one plain line** says what is happening and how long is left. If a step fails, it says why and offers the fix.
- **The Workflow panel** shows the film's steps as cards. Open one to see what it made, and change its tool or settings.
  Saying it works too: `use 1 take`, `use kokoro for the voice`.
- **`save this as my-style`** keeps the changed workflow as a recipe for later films.
- Every chat has its own address, and films keep rendering if the page or the server restarts.

## Shorts and the channel

Open **Channel** in the side bar.

![An episode's three Shorts, ready to watch](docs/images/ui-shorts.jpg)

A finished episode gives three upright Shorts: the hook, the riddle without its answer, and the funniest scene. They are cut
from the film, so nothing is generated. Change a time or a title, and make that one again.

![The Channel page: which Shorts stay Public](docs/images/ui-channel.jpg)

*A made-up channel.*

**Channel** uploads an episode or a Short with its words and thumbnail, sorts playlists, makes weak Shorts Unlisted (with undo)
and shows YouTube's numbers. Every change is shown first and waits for your yes; uploads are Private unless you say Public.
You sign in once, in your own browser: [how](docs/08-running.md#shorts-and-the-youtube-channel-adr-0057). Some things YouTube
only allows by hand, and the page lists them.

## Editing

An edit changes only what it names and makes only what changed. `undo` steps back, and nothing is ever deleted.

**A narrated film**

```
make shot 2 seven seconds
cut shot 4
shot 6 zoom in
in shot 2 change "forgot" to "lost"
```

**Your own clips**

```
join these with a crossfade
trim the dead air                              the quiet ends, and pauses over 0.6 s
put the second clip first
cut the ums from the intro
let Pim's voice start just before the cut      the sound leads its picture (a J or L cut)
add tense background music                     it steps back while somebody speaks
add captions                                   from the words heard in the clips
```

Clips are brought to one loudness when they are joined. An edit that cannot be done is refused when you say it, with the reason.

## How a run works

```
story ─▶ shots ─┬─▶ voices ─▶ word timings ─┐
                ├─▶ pictures ───────────────┼─▶ edit ─▶ final film
                ├─▶ animated shots ─────────┤
                ├─▶ sound effects ──────────┤
                └─▶ music ──────────────────┘
```

| Step | Tool |
|---|---|
| Story, shots, edits | Qwen3.5 35B (`qwen3.5-35b-a3b`), through Ollama |
| English voice | Kokoro |
| Hindi voice | Maya 2 |
| Word timings, and the words in your clips | Whisper |
| Pictures | FLUX.2 klein, or photographs you attach |
| Picture check | Qwen3-VL looks at each picture; a wrong one is drawn again |
| Animated shots | MiniMax H3 on Colab; it paints small previews, and the picture check picks one |
| Music | ACE-Step, or a simple synthesised bed where there is no memory for it |
| Sound effects | Real CC0 recordings in [`sounds/`](sounds/library.yaml), named in the film's `sounds.yaml`; Stable Audio 3 makes what is not there |
| Final film | ffmpeg for stills; Chrome, frame by frame, for everything else |

One heavy model is in memory at a time. Every result is kept under a hash of what made it, so running again makes only what
changed, and a run that stops carries on from where it was. Which tool does which step is data, in
[`profiles/`](profiles/): adding a model never touches the core.

## What costs Colab units

Only painted shots and what you start on Colab yourself. **The prompts and pictures of those shots go to your Google account's machine.**

| | Colab T4 | Units |
|---|---|---|
| A 7 s animated shot, previews only (what the chat makes) | about 26 min | about 0.9 |
| The same shot at full size (`…in full quality`) | about 52 min | about 1.9 |
| A 5 s talking shot, preview size | about 9 min | about 0.3 |
| Narrated films, joining and editing clips, editing any film | none | 0 |

- A T4 with high memory uses 2.17 units an hour, measured. **The studio asks before a film that would use more than 3.**
- The machine gives itself back after 15 idle minutes. `scripts/colab/run.sh --stop` ends it at once.
- Editing or re-rendering an animated film never paints again unless you name that step.
- The language model can run on Colab too (`scripts/colab/brain.sh up`), to leave the Mac's memory free.

## The command line

```bash
avs run <dir> --profile hybrid-fast --format short        # a film from a folder with topic.txt
avs timeline                                              # the last run step by step: start here when something is wrong
avs chat "http://127.0.0.1:4321/#/t/thr_…"                # everything that happened in a chat, problems last
avs redo image --from-run <id> --set providers.mlx/flux2-klein.steps=6      # one step again, the rest kept
avs shorts plan <episode>                                 # three Shorts of a finished episode; then: edit, make
avs youtube upload <episode>                              # what would go to YouTube; --confirm sends it
avs recipe list                                           # also: show, check, estimate, edit, run
avs episode import ep-2 <dir> --series vikram-betaal      # an episode from its tables; then check, make, join
avs recipe estimate animated-3d --minutes 0.5             # what a film would cost in Colab units
```

`avs` with no arguments lists every command. The main profiles:

| Profile | Makes |
|---|---|
| `animated-3d`, `dialogue-3d` | animated films, painted by H3 (with `--format animated`) |
| `hybrid`, `hybrid-fast` | narrated films; `fast` draws smaller pictures and scales them up |
| `fast-animated`, `character` | narrated films drawn in the browser; `character` adds a drawn narrator |
| `footage` | your own clips, from `<dir>/video/` |
| `episode` | one scene of an episode; `avs episode make` runs it |
| `mock`, `mock-animated`, `mock-episode` | the whole pipeline with no models |

## Off by default

- **Upscaling** an animated film's clips (SeedVR2, RelayVSR, or a second pass by H3) through ComfyUI. **Not yet tested**:
  no workflow has finished on a GPU, so its time and cost are not known. [How to turn it on](docs/08-running.md#comfyui-adr-0041).
- **Continuing a clip**: an H3 shot can go on from the last frames of another, with their sound. It works by hand with
  `scripts/h3.sh`; the chat does not offer it.

## Good to know

- **Look at every painted shot.** H3 is not reliable in fast action: a limb can double or a jump can happen twice.
- **MiniMax H3's licence grants no rights in the USA, the EU, the UK or South Korea**, and a public post must say it is
  machine-generated. Every model's licence is in [`sidecars/NOTICE.md`](sidecars/NOTICE.md).
- **Generated people have no recognisable face.** A picture model cannot draw the same person twice, so narrated films show them from
  behind or far away. Attach photographs when a face matters.
- **One film renders at a time.** The Mac has no fan, and two heavy models do not fit in its memory.
- The server listens on this machine only and has no login.

## Working on it

```bash
bun run check    # types, lint, boundaries, generators, docs and every test; green is the only definition of done
```

Start with [`AGENTS.md`](AGENTS.md). Then:

| | |
|---|---|
| [Architecture](ARCHITECTURE.md) | from a typed sentence to a video, end to end |
| [Running it](docs/08-running.md) | setup, every profile, Colab, ComfyUI, and what to do when something is wrong |
| [The chat](docs/11-chat.md) · [Editing](docs/10-editing.md) | everything they understand |
| [Providers](docs/02-providers.md) · [Extending](docs/05-extending.md) | the models, and how to add one |
| [Decisions](docs/adr/README.md) | what was decided and why |
| [Experiments](docs/experiments.md) | what was measured, including what failed |
