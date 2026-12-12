# 08 — Running it

*Commands, and what to reach for when something is wrong.*

## Setup, once

```bash
bun install
uv venv sidecars/.venv --python 3.12
bun run sidecar:install          # mlx, mlx-whisper, mlx-audio, mflux, misaki[en]
brew install ffmpeg-full         # NOT plain ffmpeg — see below
bun run doctor --fetch           # pull the weights the profile needs
```

**ffmpeg must have libass.** Homebrew's default `ffmpeg` bottle ships without it (and
without libfreetype, so `drawtext` is not a fallback), which makes burned captions fail
with "No such filter: subtitles" deep inside a render. `ffmpeg-full` is keg-only and
carries libass, freetype, fontconfig and harfbuzz; the binary is found automatically, or
set `AVS_FFMPEG`.

---

## Running

```bash
bun run demo         # base profile: everything real
bun run demo:voiced  # real narration, mock images — the fast way to hear it
bun run demo:fast    # mock models, real renderer — watchable in ~1s
bun run demo:mock    # no models, no ffmpeg; what CI runs
avs run <dir> --profile <id> --format <id> [--topic "..."] [--minutes n] [--seed n]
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

A fixture directory may hold `topic.txt`, `script.txt` and `sources.md`. Source notes are
hashed into the script unit, so editing them regenerates the script and nothing else.
Put images in a folder and point a profile at it; `fixtures/spiderman/images/` has a
README covering both routes.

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
avs timeline                     # START HERE: last run step by step, stage > unit > model call
avs timeline --failed            # just the failing units and the calls they made
bun run doctor                   # ffmpeg+libass, sidecar venv, weights per profile
bun run trace                    # last run: per-stage units, durations, provider
bun run trace --failed           # just the failures
bun run trace --unit image-0003  # one unit: identity, paths, out, error, PARENTS
bun run trace --json             # the rows, verbatim
```

`avs timeline` joins `stage_runs`, the run's artifacts and `llm_calls` into one ordered
tree, leads with the first failure and the slowest step, and ends every line with the
command that shows its full detail. It records nothing new (ADR 0010); `--json` is the
same steps, verbatim.

It also says why a run exists. A re-render's header names the run it came from, the
edit node it rendered at, the instruction and the director turn that staged it
(`runs.from_run`/`from_node`, `edit_nodes.turn_id`). Director turns that concern the run
(`tool_calls.run_id`: the run a call started, else the one it read or changed) appear
in time order, before the stages or after them, with every tool call and refusal.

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

`check_film --source pixels` samples each caption line and each shot at 25/50/75 %;
a fault seen at one sample is `info`, held across two it gates. `verify_render` fixes
its expectation from the Timeline before reading the file, and always lists
`remaining` — what even a clean result does not establish.

### "this timeline needs transitions, which ffmpeg/kenburns cannot draw"

A render refused a film it cannot draw rather than flattening it (ADR 0017). The
Timeline is v2 and asks for something the renderer lacks — `elements`, `transitions`,
`captionMotion`, `audioTrim`, `video` or `blocks`. Route `render:` to
`browser/hyperframes` (it draws all but `video`, which waits on plan 07 S6). A reader of
a recorded film (`avs check-film`, the editor) says the same thing, because it reads v1
and will not read a richer film with its layers lost — except blocks laid over a film,
which it reads past to the base track; `check_film --source pixels` and `look_film`
draw the whole film, blocks included.

### Motion graphics: blocks

```bash
avs tool find_block --json '{"query":"name a person"}'     # ≤ 5 blocks, each variable with its role, range, default
bun run blocks:check                                     # the gate; ~6 s a block in Chrome (`--static` skips Chrome)
bun run scripts/experiments/motion.ts                    # the `motion` corpus: 10 briefs, ~10 min
```

A block is `compositions/blocks/<id>/block.yaml` + `block.html` (ADR 0022). Editing
one changes the render key of every film that draws it, and only those.

### It looks hung

Check in this order:

1. `run.log` — a sidecar logs before its slow phases, including imports.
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
| Time | FLUX dominates: ~24s an image, so ~180 images is ~70 minutes |

`demo:fast` and `demo:mock` exist because iterating on script and pacing should not cost
image time — and `00-overview` ranks script, voice and pacing *above* images anyway.

---

## Before claiming it works

```bash
bun run check
```

typecheck · eslint · dependency-cruiser boundaries · conventions · registry · provider
docs · agent packs (with their 12 kB budget) · blocks (in Chrome) · migrations · tests. Green is the only definition of done, and narrowing the check
to make it pass is not a fix.
