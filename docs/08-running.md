# 08 — Running it

*Commands, and what to reach for when something is wrong.*

## Setup, once

```bash
bun install
uv venv sidecars/.venv --python 3.12
bun run sidecar:install          # mlx, mlx-whisper, mlx-audio, mflux, misaki[en]
bun run sidecar:install:ace      # ACE-Step music, in its own venv (~0.8 GB)
brew install ffmpeg-full         # NOT plain ffmpeg — see below
bun run doctor --fetch           # pull the weights the profile needs
```

**ffmpeg must have libass.** Homebrew's default `ffmpeg` bottle ships without it (and
without libfreetype, so `drawtext` is not a fallback), which makes burned captions fail
with "No such filter: subtitles" deep inside a render. `ffmpeg-full` is keg-only and
carries libass, freetype, fontconfig and harfbuzz; the binary is found automatically, or
set `AVS_FFMPEG`.

**Bun must satisfy `engines.bun` in package.json.** Bun 1.2.17 has its test run
SIGKILLed late, near the ffmpeg-spawning tests: macOS kills it with EXC_GUARD because it
closes a file descriptor that was already closed and has since been reused by a guarded
system descriptor (`~/Library/Logs/DiagnosticReports/bun.exe-*.ips`). 1.4.5 runs green.
Bun does not enforce `engines`, and `bun run` hands nested `bun` calls to whatever is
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
| `track` | — | `footage`, plus each clip **measured**: cuts, hands + pose, a person matte (the camera's path is off until its spike runs, plan 07 S14) | browser, as `footage` |
| `mock-track` | — | `footage`, with **made-up** hands (one reach), a still ellipse for a matte and a slow pan for the camera — the `effect` path in seconds, no model | browser, as `footage` |
| `mock-character` | fixture | mock | browser, with a drawn narrator — silent mock voice, so the mouth stays shut |
| `character` | LLM | photo or generated | browser, with a narrator who talks and gestures (`lipsync: [envelope/rms]`) |
| `presenter` | LLM | photo or generated | browser, with a generated 3D presenter who talks (`lipsync: [mlx/liveportrait, envelope/rms]`, ADR 0026) — **opt-in**, pending its batch eval |

A character film is any profile that routes `lipsync`; the rig is named on its provider
(`envelope/rms: { character: pip }`) and the shot designer is told to pick gestures by
`ollama/qwen-beats: { gestures: true }`. Rigs live in `characters/<id>/` (format and
rules: `characters/pip/rig.yaml`); `loadRig` refuses a rig whose drawing lacks a part
it names.

The `presenter` profile's narrator is a `portrait` rig (`characters/presenter/rig.yaml`:
a generic prompt, a seed, pose edits). Make its sheet once per channel, under the shared
heavy lock — it is one FLUX.2-klein image per pose:

```bash
avs character sheet presenter --dry-run   # the mflux commands, nothing loaded
avs character sheet presenter             # -> characters/presenter/sheet/{front,<pose>}.png + sheet.json (timings)
avs character sheet presenter --force     # remake images already there
```

`mlx/liveportrait` needs `mlx-liveportrait` in the sidecar venv (`bun run sidecar:install`,
pinned in `sidecars/requirements.txt`) and its weights (`avs doctor --profile presenter --fetch`).
Without either, or without the sheet, each beat falls back to `envelope/rms` and the drawn `pip`.
Its knobs: `lipOpen` (mouth at level 3, default 100 of LivePortrait's 120), `blink`, `swayDeg`.

### Image-to-video (ADR 0027)

`--animate hero` (the default: the opening shot), `all` (every shot) or `off`, over the
profile's `animate:`; the run line prints the level and `runs.animate` records it, so a
re-render keeps it. `animate shot 3` (the `animate` op) marks one shot on a finished film;
its re-render makes that clip and reuses every other. The profiles that route
`video: [sdcpp/wan2.2-ti2v-5b-q4, none]` are `hybrid`, `hybrid-fast`, `fast-animated`,
`vertical`, `supplied`, `character` and `presenter`; `base` and the mocks do not.

The model is Wan2.2-TI2V-5B as pre-quantized GGUF, run by stable-diffusion.cpp's `sd-cli`,
with the tiny `taew2_2` encoder/decoder in place of the full Wan2.2 VAE (ADR 0027; settings
ADR 0029). Install once, each under the shared lock:

```bash
scripts/build-sdcpp.sh     # release master-1233-571e42f zip, sha256-checked (SDCPP_ZIP=<zip> for one already fetched)
scripts/fetch-wan-gguf.sh  # ~7.1 GB, each file pinned by revision + sha256 (WAN_GGUF_FROM=<dir> to copy)
```

- The binary lands at `vendor/stable-diffusion.cpp/build/bin/sd-cli`; elsewhere, set
  `AVS_SDCPP_BIN`. `build-sdcpp.sh --source` builds the same commit with Metal instead.
- The weights land in `models/wan2.2-ti2v-5b-gguf/`, or wherever `AVS_WAN_GGUF_DIR` points:
  `Wan2.2-TI2V-5B-Q4_K_M.gguf` (`QuantStack/Wan2.2-TI2V-5B-GGUF` 57437632dd, Apache-2.0),
  `umt5/umt5-xxl-encoder-Q4_K_M.gguf` (`city96/umt5-xxl-encoder-gguf` b535255bee,
  Apache-2.0) and `taew2_2.safetensors` (`madebyollin/taehv` 9055eee, MIT). The full
  `VAE/Wan2.2_VAE.safetensors` is not read at runtime.
- `avs doctor --profile hybrid-fast` names every missing binary or file on its
  `video sdcpp/wan2.2-ti2v-5b-q4` line (a warning: the chain ends in `none`, so the film
  ships with stills).

What the provider runs, per animated shot (measured on this 32 GB M4: 442 s, 5.0 GB peak —
about 3.7 min per second of clip, so `hero` adds ~8 min):

```bash
sd-cli -M vid_gen --diffusion-model <Wan Q4> --tae <taew2_2> --t5xxl <umt5> -i <still> \
  -p "<picture description>. The main subject stays in place. Static camera, locked-off tripod shot. Same scene throughout." \
  -n "<Wan's own negative>" --sampling-method euler --steps 10 --flow-shift 3 --cfg-scale 6 \
  --extra-sample-args "guidance_schedule=6x4+1x6" --cache-mode easycache --flash-attn auto \
  -W 480 -H 832 --video-frames 49 --fps 24 --seed <run seed + beat>   # 832x480 for 16:9
```

One clip per picture (shots reusing a picture reuse its clip), and only for a picture where something moves on its own: the `motion` stage asks qwen first (ADR 0030 addendum; `avs trace --llm` shows the `ambient` calls). The ~2 s clip (49 frames;
`frames` allows up to 73) becomes a seamless loop (ADR 0030, 0031, `shared/cinemagraph.ts`): the
first 5 frames dropped, a pop softened, deflickered, colour-matched to the still, the last 11
frames crossfaded into the first (33 frames), slowed 2x to 66 for a shot over 3 s. A clip that
barely moved (under 5 % of the frame varying by over 1.5 grey levels), turned into another
picture (drift over 25) or changed colour (colour drift over 7) is dropped with a note and the
shot keeps its still (ADR 0031 and its addendum; `bun run scripts/clip-check-set.ts <dir>`
prints the check on a folder of labelled clips). Compose loops it across the whole
shot with the shot's camera move on the clip; never backwards. A 97-frame clip took 1212 s and broke the picture
(experiments row 15), so longer clips are refused. The prompt describes the picture and asks
for a locked camera only: an event ("lifts off") makes the model invent a new scene. Without the install each
animated beat keeps its still and camera move (`avs timeline` shows `video` "shipping
without"). Knobs on `sdcpp/wan2.2-ti2v-5b-q4`, defaults as above: `frames` (4n+1), `fps`,
`steps`, `cfgScale`, `flowShift`, `guidanceSchedule`, `cacheMode`, `flashAttn` and
`extraArgs` (appended to `sd-cli`). Do not use docs' `--flash-attn off,diffusion=on`: 4x
slower here. An animated film needs the
browser renderer, so those profiles
route `render: [ffmpeg/kenburns, browser/hyperframes]` — a still film still renders in ffmpeg.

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

The first shot sets the VM up: it sends the prebuilt `sd-cli` (`models/colab/sdcpp-cuda-t4.tgz`, or wherever
`AVS_COLAB_TGZ` points; a worktree points it at the main checkout's) while the VM downloads the weights, each checked by
sha256. The session `avs` then stays up for the next shot, and gives itself back when it has been idle. Uploads, weights
and finished shots are kept while it lives, so after a failure the same command goes on from there. Always `--stop`: an
open T4 with high memory, which it asks for, uses 2.17 compute units an hour (measured). What was painted is kept by content in `.cache/h3` (`AVS_H3_CACHE`).

### Characters who talk to each other (ADR 0044)

```bash
bun run src/cli/index.ts run fixtures/dialogue --profile dialogue-3d --format animated
scripts/colab/run.sh --stop
```

`script.txt` is the story, with any lines that must be said word for word. Each line is one shot of whoever says it. A
character needs a `voice` in `series/<id>/series.yaml`: a Kokoro voice, such as `af_bella`. A shot is painted 3.3 s longer
than its line, because H3 starts late, and then cut to the line: about 9 minutes of a T4 for a 5 s shot at 352x608.
`quality.txt` in the folder (`preview` or `final`) picks the size. `maxShots` on `ollama/h3-dialogue` caps the film.
What was painted before the cut stays in `.cache/h3`. By hand, `voice.wav` in the folder for `scripts/h3.sh` is the line.

**A long one, without a GPU.** Over 20 shots, the brain writes a part of the film for each paragraph of `script.txt` (an empty line between
them, 20 shots a part at most), and is told the last lines before it. With `video` off, `series/speaker` puts whoever talks in the place, cut from
their sheet, and the Kokoro recordings are what is heard. Their mouths do not move. `stt` off is no captions.

```bash
bun run src/cli/index.ts recipe edit dialogue-3d --as dialogue-mac-test "off video" "off stt" "tool image series/speaker" \
  "tool music ffmpeg/bed" "tool render ffmpeg/kenburns" "set ollama/h3-dialogue maxShots=324"
AVS_BRAIN_URL= bun run src/cli/index.ts recipe run dialogue-mac-test <dir> --format long   # AVS_BRAIN_URL empty: never Colab
```

### On a Modal GPU (off)

`scripts/gpu.sh` asks it only when `BACKENDS` names it, as it does Kaggle below.
**Never run: there is no account or token**, so nothing here is measured, only tested offline. The Starter plan gives $30 of compute a month and bills by the second.
Modal wants a payment card on file before it gives a GPU. **The pictures and the prompt go to that Modal account.**

To turn it on:

1. The owner runs `uvx modal@1.7.1 token new`, which opens a browser. Never print or commit `~/.modal.toml`.
2. At modal.com/settings/usage, set the workspace budget to $25. That is the limit Modal itself keeps.
3. `scripts/modal/run.sh <job-dir> <out-dir>`, or `BACKENDS=modal scripts/h3.sh ...`. `GPU=A100-40GB` takes a faster card than the L4.

- **The spend guard** refuses a job (exit 75) whose worst case, its time limits at list price, would take the month past $25. Modal's guide gives billing
  figures only to the Team plan, so the month is what this Mac wrote down in `~/.config/avs/modal-spend.jsonl`, or Modal's figure where it
  gives one and that is higher. The list does not see jobs from another computer or the dashboard; the budget of step 2 does.
- The first job builds the image and downloads the weights, on a machine without a GPU. They stay in the volume `avs-weights`.
- `QUEUE=180` seconds without a machine is exit 75. `TIMEOUT=2400` seconds of painting ends the job. `timings.json` has the seconds and the cost.
- The prebuilt `sd-cli` holds code for the T4 and a portable form (PTX) that the driver compiles for a newer card at first use. So it should run on
  an L4 and an A100 without a build; that is read from the file, not yet seen.

### On a free Kaggle T4 (off)

**Not yet usable here: on 2026-12-27 the account was given neither a GPU nor the internet** (`docs/experiments.md`, `kaggle`),
so nothing below has painted a shot. Kaggle has no SSH, so a job is sent, waited for and fetched. **The frames, pictures and prompt go to
that Kaggle account**, as a private dataset and a private kernel.

1. Make an account at kaggle.com and **verify its phone number** (Settings). Without that Kaggle accepts the job, gives
   it no GPU and no internet, and says nothing.
2. Settings, API, create a token, and save it as `~/.kaggle/access_token` (`chmod 600`). Never commit or paste it.
3. `uv tool install kaggle`, then:

```bash
kaggle quota                       # GPU hours left this week, out of 30
scripts/kaggle/run.sh --check      # a minute, sends no files: is a GPU given, and the internet?
scripts/kaggle/run.sh <job-dir> <out-dir>          # any job: a folder with a run.sh, which writes to $OUT
```

- The first job runs that check by itself, then sends the prebuilt `sd-cli` (83 MB, `AVS_COLAB_TGZ`) as the dataset `avs-sdcpp`, once. To replace it, delete
  that dataset on kaggle.com. The job's own files are the dataset `avs-job`, whose older versions are deleted.
- The weights are downloaded again in every job: nothing on the machine outlives it.
- Exit 75 means Kaggle has no GPU for us (no token, less than half an hour of quota, a refused push, no GPU in the kernel, or
  `QUEUE=180` seconds in the queue, after which the run is deleted). Exit 1 is the job's own failure, with the end of its log.
- `TIMEOUT=3600` seconds ends a job that hangs. Stopping `run.sh` does not stop the kernel: `kaggle kernels delete <user>/avs-run` is meant to.
- One job at a time: the kernel and the job's dataset have one name each.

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
| Colab L4 | not measured: Google had none | | |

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

For models sd.cpp does not run. Nothing uses it by default.

```bash
scripts/comfy/install.sh        # about 2 GB into vendor/ComfyUI, with its own venv; reads the weights already in models/
bun scripts/comfy/run.ts workflows/comfy/wan2.1-vace-repaint.json out \
  control=@depth.mp4 image=@reference.png prompt=@prompt.txt width=480 height=832 frames=17 seed=42
```

`run.ts` starts the server, runs one workflow and stops the server. `name=@file` sends a file, or reads a `.txt` as text. In a film, put
`comfy/workflow` in a profile's `video` route. A worktree needs `AVS_COMFY_DIR` pointed at the main checkout's `vendor/ComfyUI`.

| Workflow | Makes | Weights | Runs on |
|---|---|---|---|
| `wan2.2-ti2v` | a clip from a still | those of `fetch-wan-gguf.sh` | the Mac |
| `wan2.1-vace-repaint` | depth frames painted over | those of `fetch-vace.sh` | the Mac |
| `h3-reference` | MiniMax H3: 3 pictures and a blockout video as references, with sound | `fetch h3`, 50 GB | Colab; **not run yet** |
| `h3-depth` | the same pictures, with Blender's depth frames as a ControlNet instead of the blockout video | `fetch h3` | Colab; **not run yet** |
| `h3-shot` | Comfy-Org's own MiniMax H3 shot from up to 2 pictures, with sound; it can upscale inside the shot (ADR 0047) | `fetch h3-shot`, 42.7 GB | Colab; **not run yet** |
| `seedvr2-x2` | a finished clip at twice its size, from the clip alone; the finish stage's default (ADR 0047) | `fetch seedvr2`, 4.0 GB | Colab, T4; **not run yet** |
| `relayvsr-x2` | the same by another model (ADR 0046) | `fetch relayvsr`, 5.3 GB | Colab, T4; **not run yet** |
| `h3r-upscale` | a finished clip drawn again by MiniMax H3 at a short side of 1536, with its own prompt and pictures (ADR 0042) | `fetch h3`; node pack `h3-upscale` | Colab, A100; **not run yet** |
| `h3r-post` | film look over a clip: colour, halation, pro-mist, grain (ADR 0042) | none; node pack `looks` | the Mac, on its CPU; **not run yet** |
| `ltx2.5-layout-to-render` | LTX-2.5: a 24 fps layout and one styled still, at twice the asked size | `fetch ltx`, 41 GB; node pack `ltx` | Colab; **not run yet** |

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

Lightricks' LTX repositories are gated: accept the licence on both pages first, with the account the token belongs to. On a VM, `up`, `fetch h3` and `tunnel` have worked (2026-12-27, a T4); no workflow has finished on one yet.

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

| | `seedvr2-x2` (default) | `relayvsr-x2` | `h3r-upscale` |
|---|---|---|---|
| Bring up | `up T4 looks`, `fetch seedvr2` | `up T4 looks`, `fetch relayvsr` | `up A100 looks h3-upscale`, `fetch h3` |
| 352x608 becomes | 704x1216 | 704x1216 | 1536x2656 |
| Download to the VM | 4.0 GB | 5.3 GB | about 50 GB |
| Time and units | **not known**: never run, and nothing to estimate from | **not known**, the same | **estimated, not measured**: on a T4 about 2.7 h (6 units) for a 6 s clip and 9 h (20 units) for a 20 s film; on an A100 not known |
| Card memory | not known; if it runs out, set `split_latent` (node 66:105) in the file to true | not known; if it runs out, split the clip | its author: about 50 GB at 2688x1536. A T4 has 15 GB |

The estimate scales our own H3 run on a T4 (sd.cpp, 480x832, 177.7 s a step) by pixels and frames, sampling only; ComfyUI may be faster or slower.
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
attached — then only the difference is. Only `spiderman` keeps a fixed folder,
`fixtures/spiderman/images/` (its profile's comments show both routes).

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

`--profile track` runs the same film and adds the analysis stages: `shots`
(`pyscenedetect/content`, else `ffmpeg/scene`), `landmarks` (`mediapipe/tasks`) and
`matte` (`mediapipe/selfie`; `sam2/tiny` is routed second, as it measured 31–39 s a
second of footage here, see `docs/experiments.md`). One more stage exists and no
profile routes it yet: `camera` (`opencv/planar`: ORB +
RANSAC homography per sampled frame against the shot's anchor, through keyframes, CPU
only; a frame that does not fit one plane is `unresolved` with the reason, and the
next steady stretch starts a new anchor; on once the `camera` spike row passes). Add `camera: [opencv/planar]`
to a profile's `route` to run it (results in `docs/experiments.md`). Each is one unit per clip, cached on the
clip, so only the first run pays; `--set providers.mediapipe/tasks.fps=30` samples
denser (the default is 15 a second, at 720p long edge). The `analyze` tool does the same
for an existing footage run (`avs tool read_tracks '{}'` summarises the result). The
sidecars need `bun run sidecar:install` (MediaPipe, SAM 2, PySceneDetect); weights come
from Hugging Face on first use (`avs doctor --fetch`). Their accuracy and speed per
provider are in `docs/experiments.md` (`track`).

On a measured footage film, an `effect` op (docs/10-editing.md) puts a reactive block on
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
its header — it no longer ships as one grey note among eight.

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
| Money | zero — everything is local |
| Disk | ~7 GB of weights for the `base` profile |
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
