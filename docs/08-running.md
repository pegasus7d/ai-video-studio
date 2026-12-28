# 08 — Running it

*Commands, and what to reach for when something is wrong.*

## Setup, once

```bash
bun install
uv venv sidecars/.venv --python 3.12
bun run sidecar:install          # mlx, mlx-whisper, mlx-audio, mflux, misaki[en]
bun run sidecar:install:ace      # ACE-Step music, in its own venv (~0.8 GB)
bun run sidecar:install:sa3      # Stable Audio 3, for sound effects the library lacks (5.2 GB of weights)
brew install ffmpeg-full         # NOT plain ffmpeg — see below
bun run doctor --fetch           # pull the weights the profile needs
```

**ffmpeg must have libass.** Homebrew's default `ffmpeg` bottle ships without it (and
without libfreetype, so `drawtext` is not a fallback), which makes burned captions fail
with "No such filter: subtitles" deep inside a render. `ffmpeg-full` is keg-only and
carries libass, freetype, fontconfig and harfbuzz; the binary is found automatically, or
set `AVS_FFMPEG`.

**Bun must satisfy `engines.bun` in package.json**: macOS kills the test run of an older one. Bun does not enforce `engines`, and `bun run` hands nested `bun` calls to whatever is
first on PATH, so `bun --version` in one shell proves nothing about another. Check every
copy with `which -a bun`. `test/scripts/bun-version.test.ts` fails by name when the wrong
one runs the suite.

---

### The music bed (ADR 0035)

`hybrid` and `hybrid-fast` make the bed with `mlx/ace-step-1.5` and fall back to `ffmpeg/bed`,
which is what a 16 GB machine gets: ACE-Step peaks at 13 GB.
It needs its own venv (`bun run sidecar:install:ace`) and 6.3 GB of weights, without the
optional 1.7B language model, which `doctor --fetch` would pull too and so does not touch:

```bash
sidecars/.venv/bin/hf download ACE-Music/Ace-Step1.5 --exclude "acestep-5Hz-lm-1.7B/*"
```

qwen picks the mood from the topic: calm, inspiring, tense, playful, epic or sad
(`avs trace --llm` shows the `mood` call). To choose it yourself, set it in the profile and
nothing is asked: `providers: { mlx/ace-step-1.5: { mood: tense } }`. The bed is ducked about
6 dB while the voice speaks (`shared/duck.ts`).

### Sound effects (ADR 0055)

Put a `sounds.yaml` in the film's folder, one line a sound, and run the film. Shots count from 1:

```yaml
- { shot: 1-6, sound: night-forest }                  # a loop fills its shots
- { shot: 2, sound: owl-hoot, at: 1.5 }               # heard once, 1.5 s into shot 2
- { shot: 4, sound: footsteps-dry-leaves, gainDb: -4 } # 4 dB under its usual level
- { shot: 5, make: a thick rope snapping, seconds: 2, hits: 1 }
- { shot: 5-6, make: a wide slow river at night, loops: true }
```

**The library** (`sounds/library.yaml`) has `footsteps-dry-leaves`, `owl-hoot` and `sword-draw`, heard once, and
`night-forest`, `night-wind-trees` and `torch-fire`, which loop. All are real recordings under CC0: free on a monetised
channel, no credit owed. To add one, put a `.flac` beside them and fill in every field of its entry; another licence is refused.

**`make:`** is for a sound the library does not have. Stable Audio 3 makes it on this Mac; `seconds` is 4 unless you say (20 for a
loop), and `hits` is how many times it should be heard. A take that is empty, distorted, one steady noise or heard the wrong
number of times is made again, three takes in all. Then the film ships without it and the run says which. A good one is kept
in `sounds/made/` and every film that asks for the same words gets that file; `take: 2` makes another. **Before you sell a film
with one of these, register with Stability** (free under $1M a year, https://stability.ai/community-license).

Changed the file? Run the film again: the pictures and voices are reused, and moving a sound makes nothing new. Sounds step back
under the voice like the music. They need `browser/hyperframes`, which every profile with an `sfx:` line has; the chat cannot
place them, and a film of supplied clips has none.

## Running

```bash
bun run demo         # base profile: everything real
bun run demo:voiced  # real narration, mock images — the fast way to hear it
bun run demo:fast    # mock models, real renderer — watchable in ~1s
bun run demo:mock    # no models, no ffmpeg; what CI runs
avs run <dir> --profile <id> --format <id> [--topic "..."] [--minutes n] [--seed n] [--animate off|hero|all]
```

| Profile | Script | Images | Render |
|---|---|---|---|
| `mock` | fixture | mock | mock — no ffmpeg, what CI runs |
| `fast` | fixture | mock | real |
| `voiced` | fixture | mock | real, with Kokoro + Whisper |
| `scripted` | **LLM** | mock | mock — fast loop for prompt work |
| `supplied` | LLM | **your photographs** | real |
| `vertical` | LLM | **photo or generated, per beat** | real, 9:16 with blurred fill |
| `base` | LLM | FLUX | real |
| `footage` | — | **your clips**, end to end, with their sound | browser, from extracted frames (ADR 0023), stepped evenly: a clip whose fps or speed is not a whole step is interpolated, which is slow (ADR 0040) |
| `mock-track` | — | `footage`, with **made-up** hands (one reach), a still ellipse for a matte and a slow pan for the camera — the `effect` path in seconds, no model | browser, as `footage` |
| `mock-character` | fixture | mock | browser, with a drawn narrator — silent mock voice, so the mouth stays shut |
| `character` | LLM | photo or generated | browser, with a narrator who talks and gestures (`lipsync: [envelope/rms]`) |

A character film is any profile that routes `lipsync`; the rig is named on its provider
(`envelope/rms: { character: pip }`) and the shot designer is told to pick gestures by
`ollama/qwen-beats: { gestures: true }`. Rigs live in `characters/<id>/` (format and
rules: `characters/pip/rig.yaml`); `loadRig` refuses a rig whose drawing lacks a part
it names.

### Stills, and what animates

A narrated film (`hybrid`, `hybrid-fast`, `fast-animated`, `vertical`, `supplied`, `character`) is stills
under a camera move: `video: [none]`, `animate: off`. The chat says so when somebody asks to animate one.
Animated films are painted by H3, below.

`--animate hero | all` and the `animate` op act only where `video` routes a tool that animates a still, which is
`comfy/workflow` with a workflow that takes `{{image}}`; no profile routes it. Its clip becomes a seamless loop (ADR 0030, 0031,
`shared/cinemagraph.ts`), and one that barely moved or turned into another picture is dropped with a note.

### An animated series, painted by MiniMax H3 (ADR 0043)

```bash
uv tool install google-colab-cli      # once
colab sessions                        # once: opens the browser to sign in
bun run src/cli/index.ts run <dir> --profile animated-3d --format animated
scripts/colab/run.sh --stop           # when the last film is done
```

One sentence of the script is one shot. **The prompts and the pictures of the series bible are sent to that Google
account's VM.** With 175 frames (7 s), a T4 takes 13 minutes at 352x608 and 26 at 480x832, so a shot with two previews
and its final takes about 52 minutes, and without the final 26. The chat asks for previews unless told "full quality" (`docs/11-chat.md`). Knobs on `sdcpp/minimax-h3`: `takes` (1: no previews), `quality: preview` (stop
at the picked preview), `model: flash`. To look before paying for finals, set `quality: preview` in the profile, then
`avs redo video --from-run <id> --set providers.sdcpp/minimax-h3.quality=final`; the previews are not painted again.
A redo of any other step never paints: it uses that run's own clips, or stops with a line that says which are missing (ADR 0048).

`scripts/h3.sh <shot-dir> <out.mp4>` paints one shot by hand: a folder with `prompt.txt`, `ref-1.png`..., `size`
("480 832 175") and perhaps `model` and `seed`. `scripts/gpu.sh` asks Colab, then the Mac, each once and with no
retries; `BACKENDS="modal colab mac"` is another order, for backends that are there. The Mac takes a job only if `sd-cli`
and all the weights are on it (`AVS_SDCPP_BIN`, `AVS_H3_DIR`), and it has never run one.

**To go on from a clip**, put it in the folder as `from.mp4` (24 frames a second, with sound; turbo only). Its last 22 frames and
their sound are pinned to the start of the new shot, beside the reference pictures (`scripts/h3/continue.dgl`), so the movement
and the music carry on. The film is only what is new, `size`'s frames less 22; `<out>-pinned.mp4` keeps the pinned frames, to
check the seam by. A shot that goes on opens where the clip ends: describe that in the prompt. By hand only: no stage uses it yet.

The first shot sets the VM up: the VM downloads `sd-cli` (stable-diffusion.cpp's official CUDA build) and the weights at the
same time, each pinned and checked by sha256. Only when that `sd-cli` does not run there does the Mac send ours
(`models/colab/sdcpp-cuda-t4.tgz`, or wherever `AVS_COLAB_TGZ` points; a worktree points it at the main checkout's). The
session `avs` then stays up for the next shot, and gives itself back when it has been idle. Uploads, weights and finished
shots are kept while it lives, so after a failure the same command goes on from there. Always `--stop`: an open T4 with high
memory, which it asks for, uses 2.17 compute units an hour (measured). What was painted is kept by content in `.cache/h3`
(`AVS_H3_CACHE`).


### A series' intro and an episode's title card (ADR 0052)

A series can name a clip every film of it opens with: `intro: intro.mp4` in `series/<id>/series.yaml`, the file beside it
(`series/vikram-betaal/` has one). The renderer then joins the film as **hook → intro → title card → story**. Two optional
files in the film's folder say the rest: `hook.txt`, the seconds of story shown before the intro (`8`), and `title-card.mp4`,
this episode's card. A run or a redo never makes the intro; it joins the file that is there.

Both clips are made by a tool, from one HTML page drawn frame by frame (Chrome and ffmpeg; no model):

```bash
bun run scripts/intro/render.ts intro <intro.json> --out series/<id>/intro.mp4 --work <a folder for its layers>
bun run scripts/intro/render.ts card --kicker "भाग 1" --title "आधी रात का वचन" --ground <first-scene.png> --out <film>/title-card.mp4
```

A card is 2.5 s and silent. With `--line said.wav` it is spoken: it lasts as long as the line and half a second more, and
the title appears when the name is said, which is taken to be after the line's longest pause (`--name-at 1.4` says it
outright). `--music theme.wav --music-from 13.9` lays the line over a soft bed from that point of the tune.

`intro.json` names the banner, the logo, the two lines of text, the picture behind the title, and optionally two painted
background clips and 7 s of music; the top of `scripts/intro/render.ts` lists every key. Each command checks its film (size,
rate, length, no repeated frame) and writes a contact sheet beside it. Times in the chat and in an edit are still the
story's own: the intro and the card are not on the Timeline.

### Characters who talk to each other (ADR 0044)

```bash
bun run src/cli/index.ts run fixtures/dialogue --profile dialogue-3d --format animated
scripts/colab/run.sh --stop
```

`script.txt` is the story, with any lines that must be said word for word. Each line is one shot of whoever says it. A
character needs a `voice` in `series/<id>/series.yaml`: a voice of `src/shared/voice-list.ts`, such as `af_bella`, or one for each language, `{ en: af_bella, hi: Vasant }`. The name says which
tool speaks it. Two characters may not
have the same voice. Change it in the page's Cast panel, in the chat ("Pim uses Vasant", "make Pim's voice deeper"), or with
`avs cast set Pim Vasant --style deep`; `avs cast check --run <id>` says whether a film kept to it (ADR 0051). A shot is painted 3.3 s longer
than its line, because H3 starts late, and then cut to the line, with the recording
laid over it (ADR 0054). A shot in which H3 took another time to say it keeps H3's voice, and the run says to look at it: about 9 minutes of a T4 for a 5 s shot at 352x608.
`quality.txt` in the folder (`preview` or `final`) picks the size. `maxShots` on `ollama/h3-dialogue` caps the film.
What was painted before the cut stays in `.cache/h3`. By hand, `voice.wav` in the folder for `scripts/h3.sh` is the line.

**Feeling (ADR 0053).** The brain gives each line an emotion (`laughing`, `angry`, `whispering`, `scared`, `sad`, `happy`, `screaming`), a strength from 1 to 3
and sometimes a sound before the words (`laugh`, `gasp`, `sigh`); say them in `script.txt` to have them. In Hindi these voices show it: Bob, Omar, Jon, Sam, Nina, Sofia and
Aliya (Libra), Arjun and Ananya (ZONOS3), Asha (VoxCPM2). Run `bun run sidecar:install:voices` once. Any other voice says the line plainly.

**A long one, without a GPU.** Over 20 shots, the brain writes a part of the film for each paragraph of `script.txt` (an empty line between
them, 20 shots a part at most), and is told the last lines before it. With `video` off, `series/speaker` puts whoever talks in the place, cut from
their sheet, and the Kokoro recordings are what is heard. Their mouths do not move. `stt` off is no captions.

```bash
bun run src/cli/index.ts recipe edit dialogue-3d --as dialogue-mac-test "off video" "off stt" "tool image series/speaker" \
  "tool music ffmpeg/bed" "tool render ffmpeg/kenburns" "set ollama/h3-dialogue maxShots=324"
AVS_BRAIN_URL= bun run src/cli/index.ts recipe run dialogue-mac-test <dir> --format long   # AVS_BRAIN_URL empty: never Colab
```

A recipe can hold more than one step of a kind, and a ComfyUI workflow as a step of its own (ADR 0049). The added ones are named `<kind>-2`, `<kind>-3`:

```bash
avs recipe edit mock --as two-pass "tool video mock/video" "tool finish mock/finish" "add-node like=finish"   # a second Finish after the first
avs recipe edit two-pass "set mock/finish scale=4 finish-2" "rename finish-2 Big pass"                          # its own setting, its own name
avs recipe show two-pass          # finish-2 ... <- beats, image, finish
avs recipe edit two-pass "remove-node finish-2"
avs recipe edit two-pass "add-workflow workflows/comfy/imported/my-upscale.json after=video"   # a ComfyUI workflow as a step, or why it cannot be one
```

### An episode, scene by scene (ADR 0056)

A longer film of a series, planned as scenes. Each scene is made and checked on its own, then they are joined.

```bash
avs episode import episode-2 ~/plans/episode-2 --series vikram-betaal   # PLAN.md and SCENE-<n>.md become episodes/episode-2/episode.yaml
avs episode new episode-3 --series vikram-betaal                        # or begin an empty one
avs episode plan episode-2 ~/plans/episode-2/SCENE-3.md                 # a table changed since: PLAN.md, or one scene's
avs episode check episode-2                # what is wrong with the plan, and with the scenes that are made
avs episode say episode-2 "scene 7 shot 2 feeling sad 2"                # anything the chat understands, below
avs episode approve episode-2 betaal-face  # you looked at this picture beside the approved close-ups; or --all
avs episode make episode-2 --scene 3       # one scene; without --scene, every scene that is not made, one after another
avs episode show episode-2                 # which scenes are made; --json for a script
avs episode show episode-2 --scene 3       # its shots, and how much of its last run was used again
avs episode join episode-2                 # the film, with its chapters; --anyway joins a scene that has a fault
```

1. **The plan.** `PLAN.md` has a table with a row a scene (`#`, Time, Scene, Place, Who, What happens, Mood). `SCENE-<n>.md` has a
   `**Bed:**` line and a row a shot: `#`, Kind (TALK, ACT or STILL), Picture → what moves, Voice (`Asha sad 2`), Line, Secs, Sound
   effects. A word in bold in a line is a key word: a take in which it is not heard is not used.
2. **The pictures** go into `episodes/<id>/pictures/`, named as in the table. The series' own pictures are found too:
   its places, its characters and their `pictures:` (`madansena-face`). A talking shot is painted with the speaker's `face` beside it.
3. **Sounds** are names of the library (`owl-hoot @1.5` is 1.5 s into the shot) or words to make one from (`a rope snapping ×2`).
4. **Making** asks first when it may cost more than 3 Colab units (`--yes`). A made scene is used as it is until its plan changes, and
   then only what changed is made. `take: 2` on a shot paints that one again.
5. **The film.** `titleCard:` and `endScreen:` in `episode.yaml` name files in the episode's folder; the intro is the series' own.

The Workflow panel has all of it under **Episode**. In the chat: "make the next scene", "scene 7 shot 2 line: …", "scene 7 shot 2
feeling sad 2", "paint scene 7 shot 2 again", "approve the pictures of scene 7", "join the episode", or a scene's table pasted after
"scene 7:". "new episode episode-3 in vikram-betaal" starts one. `--profile mock-episode` makes and joins it all in seconds, with
nothing real in it: a way to see that a plan holds together. `AVS_EPISODE_PROFILE=mock-episode bun run ui` does the same for the tab and the chat.

### Shorts, and the YouTube channel (ADR 0057)

`channel.yaml` names the channel, its two playlists, and the folder its episodes are in. An episode there is a folder:

```
final/<name>.mp4       the film
final/youtube.md       ## Title, ## Description, ## Chapters, ## Tags
final/thumbnail.jpg    optional
PLAN.md, SCENE-<n>.md  its scenes and lines (or episode.yaml): how the three moments are found
```

`AVS_CHANNEL=<file>` uses another `channel.yaml`.

**Shorts.** On the page: Channel, then "Shorts of …". Or:

```bash
avs shorts plan episode-1                               # listens to the film once (Whisper), then proposes three
avs shorts edit episode-1 riddle --parts 7:10-7:33,8:16-8:28 --title "Who is the greatest?"
avs shorts edit episode-1 hook --at 4:50 --x 960        # frame the shot on screen at 4:50 by hand
avs shorts make episode-1                               # or one: avs shorts make episode-1 hook
```

They land in the episode's `shorts/`: the three videos, `shorts.md` with the title, description and comment for each, and a
`.contact.jpg` with a picture of every second. Look at that one: the check counts seconds with a face, and cannot tell a good
picture from a poor one. Making one takes one to two minutes. It needs Xcode's command line tools, for the face finder.

**The channel.** Every change is a dry run that prints each call, until you add `--confirm`. `--mock` (or `AVS_YOUTUBE=mock`
for the page) uses a made-up channel. Signing in, once, is yours to do:

1. On console.cloud.google.com make a project, and turn on "YouTube Data API v3" and "YouTube Analytics API".
2. In Google Auth Platform fill in the app's name, add yourself as a user, and publish it. Left as "Testing", it signs you out after 7 days.
3. Make a client of the kind "Desktop app", download its JSON, and put it at `~/.config/avs/youtube-client.json`.
4. `avs youtube signin`, and say yes on Google's page. `avs youtube signout` ends it and deletes the key.

```bash
avs youtube upload episode-1 --altered yes              # Private; --public is for everyone
avs youtube upload episode-1/hook                       # a Short, into the Shorts playlist
avs youtube tidy --keep-top 25 --keep <id>              # which would become Unlisted; then --confirm, or --undo
avs youtube playlists order "<name>" --videos <id>,<id>
avs youtube stats <id>
avs youtube by-hand                                     # what YouTube gives apps no way to do
```

- **`--altered`** answers YouTube's question about realistic AI content. Without it the question is left for you in Studio.
- **Google keeps uploads Private** from a project it has not checked, whatever you ask for. Make the video Public in Studio, or ask Google to check the project.
- **An upload that broke off**: run it again. `published.json` in the episode's folder remembers what is up, and only the rest is done.
- **"used up its calls for today"**: YouTube gives 10,000 units a day and a change costs 50. The rest can go tomorrow.
- Watch time and average view are two to three days behind. Click-through rate is only in Studio.

### Other GPUs (off)

`scripts/gpu.sh` asks only Colab, then the Mac. Two more are written. Modal has painted one shot; **Kaggle has painted none** (no T4 came in 15 minutes, 2026-12-27):

| | Turn it on | Know first |
|---|---|---|
| Modal, `scripts/modal/run.sh` | the owner runs `uvx modal@1.7.1 token new`, sets a $25 workspace budget on modal.com, then `BACKENDS=modal scripts/h3.sh ...` | needs a payment card. The script refuses a job that could take the month past $25, counting only jobs from this Mac |
| Kaggle, `scripts/kaggle/run.sh` | a token in `~/.kaggle/access_token`, `uv tool install kaggle`, then `scripts/kaggle/run.sh --check` | needs an account with a verified phone number; without one it gives no GPU and does not say so |

Modal, measured on 2026-12-27 with one 124-frame 832x480 shot: a T4 paints it in 13.2 minutes for about $0.22 at list price, peak memory 19.3 GB and
14.4 GB on the card, and SSIM against Colab's T4 is 0.997. The weights took 111 s the first time and stay in the Volume `avs-weights`. No L4, the
script's default, came in 10 and then 20 minutes, so ask for `GPU=T4`. The script's own list also counts the wait for a card, which Modal does not bill.

Both send the pictures and the prompt to that account. Never print or commit a token. Each script's header has its settings.

### The brain on a Colab GPU

The brain is `qwen3.5-35b-a3b` (Qwen3.5-35B-A3B, Unsloth's UD-IQ4_XS, 17.5 GB, thinking off): the script, the shots, the chat and the edits all run on it, and it is named in
one file, `src/core/brain-model.ts`. Any call that names
that model is answered by Colab while Colab has it loaded, and by the Mac's own Ollama whenever it does not: no
session, a dead tunnel, or an error in the middle of an answer. There is nothing to switch. **What Colab answers has
been sent there: the prompt, so the topic and the script.** Every other model stays on the Mac.

```bash
scripts/colab/brain.sh up        # its own session, on an L4; GPU=T4 for the cheaper one
scripts/colab/brain.sh status    # who answers now
scripts/colab/brain.sh down      # close the tunnel and stop the session
```

Measured on 2026-12-26 with the two prompts of `docs/experiments.md` (`colab-brain`):

| | speed | first answer | cost |
|---|---|---|---|
| Mac M4 | 24 tokens/s | 40 s, with a cold load | nothing |
| Colab T4 | 12.7 tokens/s | 10 minutes after `up` | 1.32 units an hour (an ordinary T4) |
| Colab L4 | not yet tested | | |

A T4 holds only 79% of the model, so **it is half as fast as the Mac**: worth it to keep the Mac's memory free for a
render, not for speed. That is why `up` asks for an L4, whose 24 GB would hold all of it.

- **It ends itself.** After 15 minutes without a question the VM gives itself back, also while the Mac sleeps;
  `AVS_BRAIN_IDLE_MIN` sets another number. The Mac answers from then on.
- **One GPU at a time.** Colab Pro refused a second GPU session while one was up, of either kind (2026-12-26). So the
  brain and the painting have a session each (`brain`, `avs`) and take turns: `colab/run.sh` stops the brain when it is refused
  a T4, because the Mac can answer for it, and `brain.sh up` leaves a painting alone. An account that allows two runs both.
- With no GPU to be had, both scripts say so and stop; neither tries again by itself. Google can take 3 minutes to say no.
- Before a call the studio asks Colab whether the model is loaded: 2 seconds at most, and the answer holds for 10.
- `AVS_BRAIN_URL` moves the address (default `http://127.0.0.1:11435`); set to nothing, the brain stays on the Mac.
  `OLLAMA_HOST` is the Mac's side, `http://127.0.0.1:11434` by default, and moves every other model.
- The Mac falls back on its own `qwen3.5-35b-a3b`, the same weights under the same name in `ollama list`. It takes
  most of a 16 GB Mac, so do not let it answer during a render.
- If the tunnel drops, `up` opens it again in seconds.

### ComfyUI (ADR 0041)

For models sd.cpp does not run. Nothing uses it by default, and no workflow has finished on a GPU here.

```bash
scripts/comfy/install.sh        # about 2 GB into vendor/ComfyUI, with its own venv; reads the weights already in models/
bun scripts/comfy/run.ts workflows/comfy/<workflow>.json out image=@reference.png prompt=@prompt.txt seed=42
```

`run.ts` starts the server, runs one workflow and stops the server. `name=@file` sends a file, or reads a `.txt` as text. In a film, put
`comfy/workflow` in a profile's `video` route. A worktree needs `AVS_COMFY_DIR` pointed at the main checkout's `vendor/ComfyUI`.

| Workflow | Makes | Weights | Runs on |
|---|---|---|---|
| `h3-reference` | MiniMax H3: 3 pictures and a blockout video as references, with sound | `fetch h3`, 50 GB | Colab; **not yet tested** |
| `h3-depth` | the same pictures, with depth frames as a ControlNet instead of the blockout video | `fetch h3` | Colab; **not yet tested** |
| `h3-shot` | Comfy-Org's own MiniMax H3 shot from up to 2 pictures, with sound; it can upscale inside the shot (ADR 0047) | `fetch h3-shot`, 42.7 GB | Colab; **not yet tested** |
| `seedvr2-x2` | a finished clip at twice its size, from the clip alone; slow (about 9 min per 5 s clip on a T4), for hero close-ups | `fetch seedvr2`, 4.0 GB | Colab, T4; runs, quality not yet judged |
| `relayvsr-x2` | the same by another model, about 12x faster (30–45 s per 5 s clip on a T4); the finish stage's default (ADR 0046) | `fetch relayvsr`, 5.3 GB | Colab, T4; runs, quality not yet judged |
| `h3r-upscale` | a finished clip drawn again by MiniMax H3 at a short side of 1536, with its own prompt and pictures (ADR 0042) | `fetch h3`; node pack `h3-upscale` | Colab, A100; **not yet tested** |
| `h3r-post` | film look over a clip: colour, halation, pro-mist, grain (ADR 0042) | none; node pack `looks` | the Mac, on its CPU; **not yet tested** |
| `ltx2.5-layout-to-render` | LTX-2.5: a 24 fps layout and one styled still, at twice the asked size | `fetch ltx`, 41 GB; node pack `ltx` | Colab; **not yet tested** |

To add one: in ComfyUI choose *Export (API)*, save it in `workflows/comfy/`, and write `{{image}}`, `{{prompt}}`, `{{seed}}` and so on where the values go.
A node pack it needs is read, then pinned in `install.sh`.

| Variable | Default | |
|---|---|---|
| `AVS_COMFY_DIR` | `vendor/ComfyUI` | the install |
| `AVS_COMFY_URL` | none | a server elsewhere: used as it is, never started, stopped or locked for |
| `AVS_COMFY_PORT` | 8188 | the local server's port |
| `AVS_HEAVY_LOCK` | `~/Lab/avs-wt/.heavy-lock` | held while a server started here is up; `held` if the caller has it already |

On a paid Colab GPU (**the pictures, clips and prompt go to that Google account's VM**):

```bash
scripts/colab/comfy.sh up T4 looks       # or L4, A100; refuses while another session holds the account's GPU
scripts/colab/comfy.sh fetch seedvr2     # or: fetch relayvsr, h3-shot, h3; HF_TOKEN=... scripts/colab/comfy.sh fetch ltx
scripts/colab/comfy.sh tunnel &          # then AVS_COMFY_URL=http://127.0.0.1:8189 bun scripts/comfy/run.ts ...
scripts/colab/comfy.sh stop              # always: an open session costs compute units
```

Lightricks' LTX repositories are gated: accept the licence on both pages first, with the account the token belongs to. `up`, `fetch h3` and `tunnel` work on a T4.

#### Making a film's clips larger (the `finish` stage)

Off in every profile. To turn it on, add this to the film's profile:

```yaml
route:
  finish: [comfy/finish, none]
providers:
  comfy/finish:
    colorMatch: lab       # SeedVR2 only: none (its author's), lab, wavelet or adain; lab stays closest to the clip's own colours
    # another upscale:
    # upscale: workflows/comfy/relayvsr-x2.json
    # upscale: workflows/comfy/h3r-upscale.json   # the high-quality one, on a big GPU
```

Start the server as above and leave the tunnel open. Then run the film, or finish one that is already made, with the server's address:

```bash
AVS_COMFY_URL=http://127.0.0.1:8189 bun run src/cli/index.ts redo finish --from-run <id>
```

`redo finish` finishes the clips that run kept and puts the film together again; it paints nothing. `redo compose` never starts an upscale: it stops and says so (ADR 0048). Without `AVS_COMFY_URL` the clips get the film look only. `upscale: false` or `look: false` leaves that step out.
A clip finished without a server counts as done, so connecting one later does not make it larger by itself: the same command, on that run, does.

| | `seedvr2-x2` | `relayvsr-x2` (default) | `h3r-upscale` |
|---|---|---|---|
| Bring up | `up T4 looks`, `fetch seedvr2` | `up T4 looks`, `fetch relayvsr` | `up A100 looks h3-upscale`, `fetch h3` |
| 352x608 becomes | 704x1216 | 704x1216 | 1536x2656 |
| Download to the VM | 4.0 GB | 5.3 GB | about 50 GB |
| Time and units | **not known**: not yet tested | **not known**, the same | **estimated, not measured**: on a T4 about 2.7 h (6 units) for a 6 s clip and 9 h (20 units) for a 20 s film; on an A100 not known |
| Card memory | not known; if it runs out, set `split_latent` (node 66:105) in the file to true | not known; if it runs out, split the clip | its author: about 50 GB at 2688x1536. A T4 has 15 GB |

The estimate scales a measured H3 run on a T4 (sd.cpp, 480x832, 177.7 s a step) by pixels and frames, sampling only; ComfyUI may be faster or slower.
A T4 with high memory costs 2.17 units an hour (measured), from the moment `up` starts until `stop`.

#### Upscaling inside the shot (`h3-shot`)

Comfy-Org's own H3 template paints a series' shots in ComfyUI, instead of sd.cpp, and can make each one larger while it is still a latent. Off in every profile. In the film's profile:

```yaml
route:
  video: [comfy/workflow, sdcpp/minimax-h3]   # the second paints the shots this one cannot
providers:
  comfy/workflow:
    workflow: workflows/comfy/h3-shot.json
    slots: { boolean_162: true, float: 1.5 }  # the upscale, and its factor (1 to 2)
```

Bring up `up T4 looks` and `fetch h3-shot`, then `tunnel`, and run the film with `AVS_COMFY_URL` as above. The slots are the values on the author's canvas, which the Workflow panel lists by their titles; `boolean: true` is its 4-step turbo, for previews only.
It takes one or two pictures and no recorded voice: a shot with three pictures, or a line to say in a recorded voice, goes to the next tool.

| **estimated, not measured** | 480x832 | with the upscale |
|---|---|---|
| a 5 s shot on a T4 | about 42 min, 1.5 units | about 1.5 h, 3.2 units |
| a 20 s film | about 2.7 h, 5.9 units | about 5.8 h, 12.5 units |

The same scaling as above, at the template's 20 steps. Whether its int8 weights run on a T4 at all is not known: try one short shot first, and an L4 if it fails.

A fixture directory may hold `topic.txt`, `script.txt` and `sources.md`. Source notes are
hashed into the script unit, so editing them regenerates the script and nothing else.
Photographs come from the run, not the profile: put them in `<dir>/images/` (or attach
them in the chat, which lands them there) and every photo or reference directory in the
profile points at them, for `avs redo` too. The general profiles (`hybrid`,
`hybrid-fast`, `vertical`, `fast-animated`, `character`, `supplied`) name no folder of
their own; with nothing attached, a hybrid film generates every image and its log says
`no photos attached to this run`. With images attached, every one is used and nothing is
generated (`using your 5 images, generating 0`) unless `--images` asks for more than were
attached — then only the difference is.

Generated pictures carry no lettering. Both MLX image providers strip words that ask for it
(labeled, diagram, chart, sign, caption, numbers...) from every prompt and adds `no
text, no letters`; FLUX's output is then read by OCR and an image that reads two or
more words is regenerated once with the next seed (`src/shared/no-text.ts`). A label a
film needs is a motion-graphics block's job, set as real type.

Each generated still is then looked at by a local vision model (`judgeProvider:
ollama/qwen3-vl`, `ollama pull qwen3-vl:8b`, ADR 0036): is the shot's subject there, a
person in a film without people, lettering, the same subject as the first accepted still,
the previous picture again. A still that fails is drawn again with a new seed, then with a
reworded prompt (`retries: 2`), and the best try is kept; a problem that is left is a
`warning: kept after` line in the run log. Supplied photographs are never judged.
`avs timeline` and `avs trace` show every look. To turn it off, set
`providers.hybrid/photo-or-generate.judgeProvider=`.

The `judge` stage records the same verdict for each clip's first and last frame, which changes
nothing in the film. It is off in `hybrid` and `hybrid-fast` (`judge: [none]`,
ADR 0037: it cost 15 min on one reel); route `judge: [ollama/qwen3-vl, none]` to turn it on.

`scripts/check-join.sh <clip1> <clip2> [film.mp4]` says whether a join really holds those two clips: it
compares frames of the FILE with frames of the clips (SSIM), and measures the sound of each. Run it on the
clips a person sent before saying their join works.
`scripts/check-conversation.sh <clip1> <clip2> <film.mp4>` checks two talking clips joined as a conversation: no dead
air at either end or where they meet, and the second voice heard before its picture.
`scripts/check-pauses.sh <shorter than, s> <film.mp4> <clip> ...` checks that no quiet over 0.6 s is left anywhere and
that Whisper hears the same words in the film as in the clips. It loads Whisper, so take the heavy lock.

For `--profile footage`, put clips (`.mp4 .mov .m4v .webm`) in `<dir>/video/`; they play
in name order, or in the order `video/order.txt` lists them (one name a line). Nothing else in the directory is needed. With no `--format` (or
`--format auto`, which the chat sends) the film takes its first clip's shape: a 16:9
clip makes a `long`, an upright phone clip a `short`; a named format always wins. A
clip whose shape is not the canvas's is drawn whole over a blurred fill of itself
(`fit: blur`, as the explainer's stills), never between black bars. The render's notes say how many
frames were extracted and how long that took; extraction writes about 120 KB a frame at
1080p into `runs/<id>/frames/`, scratch like the rest of `runs/`.

**Effects that follow a hand** work only on made-up measurements, `--profile mock-track`: no tool here finds hands or a person's
outline in a real clip. There, an `effect` op (docs/10-editing.md) puts a reactive block on
a clip: `star-particles` scatters from the hand and is drawn either side of the person
(ADR 0025). Its motion is baked in `src/shared/bake/particles.ts` while the page is
written, from the clip's hand track — every hand in view pushes — and the page draws
frame n of it. Every layer of an effect is drawn in the clip's own rectangle on the
canvas, so the stars sit on the footage (not the fill around it) and meet the hands
where they are on screen; the person's matte is exact for the same reason. With a `camera`
path the bake runs in the scene as seen when the effect starts — the hand carried into
it, every frame carried back to the screen by the path — so the stars stay put as the
camera moves; where the path is lost they hold their last place, and
`track_unresolved` says for how much of the effect. A re-style (other
params, another seed) re-runs compose and render only; every analysis is a cache hit.
`--profile mock-track` exercises the whole path without a model.

Output lands in `artifacts/<project>/render/<provider>/`, not in `runs/`. `runs/` is
scratch and disposable; `artifacts/` and the manifest survive deleting it.

### Everything is resumable, by default

Artifacts are content-addressed, so a second run reuses anything whose input, provider,
version, params and seed are unchanged. Deleting `runs/` entirely and re-running reuses
every artifact. There is no `--resume` flag because resume is not a mode.

To force regeneration, change something real: a param, a seed, or the provider's
`version`. Do not delete artifacts to "make it rerun" — that is the manifest's job.

---

## When something is wrong

```bash
avs chat <link | thr_id>         # a pasted chat link (127.0.0.1:4321/#/t/thr_…): every turn,
                                 # every run it started, problems last; --json the same facts
avs timeline                     # START HERE: last run step by step, stage > unit > model call
avs timeline --failed            # just the failing units and the calls they made
bun run doctor                   # ffmpeg+libass, sidecar venv, weights per profile
bun run trace                    # last run: per-stage units, durations, provider
bun run trace --failed           # just the failures
bun run trace --unit image-0003  # one unit: identity, paths, out, error, PARENTS
bun run trace --json             # the rows, verbatim
```

`avs chat` starts from a conversation instead of a run. It reads the thread's messages
(text, attachment names, each reply's kind, refusal reason, runId, topic, shape, animate
level), folds each run the chat started from its `run.log` exactly as `GET /api/runs/:id`
does, and adds model-call counts, failed tool calls and the output file. The `problems`
section at the end lists refused turns, failed or interrupted runs, stage errors, missing
outputs and attachments a message names that are not uploads of that thread (the cause
of 404 thumbnails). Read-only. `GET /api/threads/:id/debug` serves the `--json` facts.

`avs timeline` joins `stage_runs`, the run's artifacts and `llm_calls` into one ordered
tree, leads with the first failure and the slowest step, and ends every line with the
command that shows its full detail. It records nothing new (ADR 0010); `--json` is the
same steps, verbatim.

It also says why a run exists. A re-render's header names the run it came from, the
edit node it rendered at, the instruction and the director turn that staged it
(`runs.from_run`/`from_node`, `edit_nodes.turn_id`). Director turns that concern the run
(`tool_calls.run_id`: the run a call started, else the one it read or changed) appear
in time order, before the stages or after them, with every tool call and refusal — and,
for loop v2, what code repaired in a call (`repaired: shot 2 read as shot-0001`) and the
goal's measure after each `look` (`measure 17`; 0 is the goal met).

`--unit` is the one to learn. It resolves `parents` to `stage/unit`, and because an
artifact id *is* the content hash of its input, that walks the exact lineage of what
produced it.

Every run also writes `runs/<id>/run.log`: one timestamped JSON line per event,
including each sidecar's stderr. If a model is slow or stuck, that is where it says so.

### Is the film right?

Three tools, each runnable by hand with `avs tool <name> --json '<args>'` and by a
director through the same surface. Every rule they report is `passed`, `failed` or
`not_run` — a rule a source cannot see is never reported as passed.

```bash
avs check-film                                         # the Timeline: timing, pacing, captions
avs tool check_film --json '{"source":"pixels"}'       # the page, in Chrome: clipped/off-frame/overlapping text, contrast, type size, blank frames
avs tool verify_render --json '{}'                     # the file: size, fps, length, sound, full decode, three seeks
avs tool look_film --json '{}'                         # artifacts/look/<run>/{shots,seams,phone}.jpg + text boxes
```

Two renders, frame by frame — after a renderer change, or to check a render repeats:

```bash
avs diff a.mp4 b.mp4 [--threshold 0.98] [--json]   # identical frames (framemd5), mean SSIM, differing frames as timed cells
```

On a character film the Timeline check also runs `caption_over_narrator`: the caption
column the composition draws (`composition/caption-zone.ts`) against the narrator's
frame. Captions move to the free side by themselves, so it fires only when no readable
column exists. A P0 finding turns the compose row red in the UI, with the finding as
its header.

`check_film --source pixels` samples each caption line and each shot at 25/50/75 %;
a fault seen at one sample is `info`, held across two it gates. `verify_render` fixes
its expectation from the Timeline before reading the file, and always lists
`remaining` — what even a clean result does not establish.

### Product demos: capture a walkthrough, point at a target

Both are tools a host (or a person) calls; neither is offered to the local director's loop.

```bash
avs tool capture --json '{"url":"http://localhost:3000","steps":[{"do":"click","target":"New invoice","say":"New invoice"},{"do":"type","target":"css=#customer","text":"Acme"}]}'
#   → artifacts/capture/<hash>/step-NN.png (before each step), after.png, events.json (box + centre of every target)
avs tool locate --json '{"image":"artifacts/capture/<hash>/step-01.png","target":"the Export button"}'
#   → {found, id, text, point, box} or {found:false, ask}; OCR cached in artifacts/ocr/<sha>.json
```

A target is visible text, or `css=<selector>`. A demo step's click lands on the start of
the narration word its `say` names (`src/shared/sync-points.ts`); `focus-zoom` zooms just
far enough to centre it (1.8–3x), and `zoom_off_target` reports a target it still cannot.

Measuring it:

```bash
bun run scripts/demo-fixtures.ts         # re-capture evals/demo/fixtures from the five fixture apps
bun run scripts/eval-demo.ts             # geometry: clicks within 2 % of centre, sync error, P0
bun run scripts/eval-demo.ts --text      # locate, the no-model baseline
bun run eval locate [--caller oracle]    # locate through qwen (sampled, 3 runs) or the oracle
```

### "this timeline needs transitions, which ffmpeg/kenburns cannot draw"

A render refused a film it cannot draw rather than flattening it (ADR 0017). The
Timeline is v2 and asks for something the renderer lacks — `elements`, `transitions`,
`captionMotion`, `audioTrim`, `video` or `blocks`. Route `render:` to
`browser/hyperframes` (it draws every v2 requirement: elements, transitions, video, blocks, a character). A reader of
a recorded film (`avs check-film`, the editor) says the same thing, because it reads v1
and will not read a richer film with its layers lost — except blocks laid over a film,
which it reads past to the base track; `check_film --source pixels` and `look_film`
draw the whole film, blocks included.

### Motion graphics: blocks

```bash
avs tool find_block --json '{"query":"name a person"}'     # ≤ 5 blocks, each variable with its role, range, default
bun run blocks:check                                     # the gate; ~6 s a block in Chrome (`--static` skips Chrome)
```

A block is `compositions/blocks/<id>/block.yaml` + `block.html` (ADR 0022). Editing
one changes the render key of every film that draws it, and only those. A block animates
through the page timeline (`timeline.set/to/fromTo`, seconds, anime.js property names —
ADR 0028); `blocks:check` renders it twice forwards and steps it once backwards.
The look's three (`table-card`, `pill-tag`, `brand-plate`) take colours and faces from
the brand kit's `--brand-*` variables; `brand-plate` with no label prints the kit's `name`.

### A channel's look: the brand kit

`brands/<id>.yaml` holds a channel's name, five colours (`highlight`, `accent`, `paper`,
`ink`, `muted`), three faces and its caption style; `brands/neutral.yaml` is the default.
A profile names it: `browser/hyperframes: { brand: my-channel }`, and the same `brand` on
`ffmpeg/kenburns`, which burns the kit's caption preset through libass (`captionMode` overrides it). Faces must be vendored
in `compositions/fonts/` (OFL, licences and sources in its `README.md`). Editing a kit,
a face or `compositions/runtime/timeline.js` changes every browser render's key.

Whether captions are drawn is the profile's `captions: on | off` (off by default), or the
person's word over it (docs/11-chat.md). The kit's `captions.style` is `plain`, `karaoke` or one of three presets both renderers draw
alike, from one layout made of the caption face's real glyph advances
(`src/shared/composition/caption-presets.ts`): `pop` (the spoken word in the highlight at
110 %, thick outline, no box), `pill` (a rounded pill of the highlight behind it, from the
face's ascender line to its descender line with 0.12 em clear each side, so p, y and g sit
inside it — both read from the glyph outlines; libass draws it as a `\p` vector shape) and `plate` (a dark translucent
rounded plate behind the 2–4 word group, the spoken word in the highlight). Type is 5.5 %
of a 9:16 frame's height, 4 % of a 16:9's.

To see the three on real frames before choosing — seconds, ffmpeg only, no render:

```bash
bun run caption:preview                         # run_mxkhpf9a (auto bright/dark/mid) + run_mxkhw9gg@6,20,28
bun run caption:preview run_x run_y@4,12 --clip run_y@3 --out artifacts/caption-preview
```

It writes `sheet-<preset>.png` (every frame, 2×3) and `clip-<preset>.mp4` (6 s) per preset.
A run's captionless base film is rendered once (ultrafast, ~20 s) and cached beside them.

### It looks hung

Check in this order:

1. `run.log` — a sidecar logs before its slow phases, including imports, and its stderr
   now arrives line by line as it is written, not after the batch. A sidecar that dies
   without a reason carries its last 40 stderr lines in the error.
2. Is it downloading? A provider can pull weights you did not ask for. `doctor` reports
   partial downloads as a warning rather than calling them cached.
3. `pmset -g therm` — the machine is fanless, and long GPU batches throttle.

Do not infer from `ps`: MLX allocates through unified memory, and RSS gave a 50x spread
across a single generation. Use the `peakMemoryGB` the sidecar reports instead.

---

## Costs

| | |
|---|---|
| Money | nothing on the Mac; painted shots use Colab units (`avs recipe estimate`) |
| Disk | 17.5 GB for the brain, ~7 GB for the voices, Whisper and FLUX |
| Time | stills dominate: ~75-100 s a 720x1280 image with FLUX (`hybrid-fast`), ~180 s at the full 1080p of `hybrid` (ADR 0037); plus the judge's ~25 s a still and any redraw (ADR 0036) |

`demo:fast` and `demo:mock` exist because iterating on script and pacing should not cost
image time — and `00-overview` ranks script, voice and pacing *above* images anyway.

---

## Measuring an agent or a corpus

`bun run eval <corpus>` is the one entry point; the corpora are rows in
`scripts/eval-corpora.ts` (`edit`, `orchestrate`, `clip-edit`, `locate`, `narrator`, `shot-designer`;
an agent id such as `editor` or `cutter` finds its corpus). Each corpus lives in `evals/<id>/` with a README saying how
its cases were chosen.

```bash
bun run eval edit --caller oracle        # reference answers through the same tools: must be 100 %
bun run eval edit --repeat 5             # qwen, five runs: prints min / median / max
bun run eval edit --repeat 5 --accept    # make it the baseline; refuses a lower min
bun run eval edit --accept --force "why" # accept a regression; the reason is kept
bun run eval edit --give tool            # ablation: no question allowed (also target, no-examples)
bun run eval edit --model <id>           # another model through the same harness
bun run eval edit --with repair,look     # loop v2's arms, one row each (also bounce)
bun run eval edit --with why             # the decision schema leads with a one-sentence reason (S10)
bun run eval orchestrate --repeat 5      # the director loop: 15 tasks + 5 bias probes
bun run eval stream --caller oracle      # six edit turns over the SSE route, replayed from rows
bun run eval stream                      # the same with qwen saying why (the chat's live view)
bun run eval clip-edit --caller oracle   # the footage corpus: 30 clip instructions, must be 30/30
bun run eval clip-edit --give one-pack   # the editor's and cutter's vocabularies in one prompt
```

`clip-edit` also counts **collateral** — a staged change to a clip the case is not about
— as a failure even when the case's own predicate holds.

`--with` adds loop v2's parts (plan 07 §4.5) to the shipping loop one at a time:
`repair` fixes small slips in an op before `checkOp` judges it, `look` gives the turn a
goal (P0 + P1 over the film as staged) so it may stage again only after a measure that
fell, `bounce` sends back once a question that already names one shot. An arm's run is
never written to `latest.json` and cannot be `--accept`ed: it is a row, not the pack.
`why` asks the model for one sentence before its choice; it is stored in
`tool_calls.why` and streamed to the chat, and measured on `edit` before the chat asks
for it (plan 07 §8). `stream` passes a turn when every row reached the live stream, the
replay from rows equals what streamed, and each call's first event arrived within
500 ms of the call starting; its oracle run is a test in `bun run check`.
`orchestrate`'s oracle passes only with `--with look`, since five of its tasks need two
stagings — that is the point of the corpus.

Run the oracle first: if it is below 100 % the corpus or a tool is wrong, and no model
number means anything. A change counts as better only when its new **min** is above the
old **max**; the eval prints that verdict in a row ready for `docs/experiments.md`.
A sampled corpus needs Ollama and minutes, so it is not part of `bun run check`; the
check only fails when a pack or a corpus changed since its number was recorded.

---

## Before claiming it works

```bash
bun run check
```

typecheck · eslint · dependency-cruiser boundaries · conventions · registry · provider
docs · agent packs (with their 12 kB budget) · blocks (in Chrome) · migrations · tests. Green is the only definition of done, and narrowing the check
to make it pass is not a fix.
