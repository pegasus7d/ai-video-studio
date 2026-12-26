# Plan 07 — Studio: footage, blocks, characters, VFX, and a director that loops

*Plan only. Nothing here is built. Assumes plans 01–06 as prior art and re-plans none of
them: where a slice below is already specified there, it is referenced by its letter.
Where those plans say "not built" and the code says otherwise, the code wins and §1 says
so.*

**Written against:** commit `b767510` (branch `avs-timeline`, 149 commits);
`src/core/{timeline,edits,tool,decision,agent-run,direction}.ts`; `src/tools/*` (seven);
`src/shared/{composition,frame-loop,browser-page,local-director}.ts`,
`src/shared/composition/contract.ts`, `src/shared/film-check/{rules,fixes}.ts`;
`src/providers/render/browser-hyperframes.ts` 1.2.0; `src/api/{chat,run-director,
director-turns,turns-route,upload-kinds}.ts`; `ui/src/components/thinking-turn.tsx`;
`scripts/{eval,eval-record,eval-editor,eval-packs}.ts`; `agents/*/AGENT.md`;
`docs/experiments.md`; ADRs 0001–0016 and 0021 (0017–0020 are drafts inside plans 02 and
03 and are **not on disk**); `~/Lab/refs/reports/hyperframes.md` (HyperFrames `e10d4a3`,
0.10.36) and `~/Lab/refs/reports/openmotion.md` (OpenMotion `e71c2b6`), cited below as
**[HF §x]** and **[OM §x]**; `~/Lab/refs/briefs/common.md` as amended 2026-12-12
(strictly open-source: every gate, scorer and judge is local). `~/Lab/refs/reports/oss-gaps.md`
(checked 2026-12-12; licences read from GitHub and Hugging Face, nothing installed or
run), cited as **[OSS §n]** and summarised in §9.

---

## 0. The decision in one paragraph

The model is not the bottleneck; the harness is, and the harness has a shape in this
repo: **what a model may say** (the IR and the op vocabulary), **what it may do** (seven
typed tools), **what it is told** (packs), **who holds the loop** (code), **what refuses
it** (checks), **what measures it** (one corpus) and **what records it** (the manifest).
Every capability the owner wants — motion graphics, product demos, characters, editing
real footage, VFX on real footage — is blocked today by the first of those, not by a
model: the Timeline is `version: 1`, a list of stills, and nothing in it can hold a video
clip, a block or a second layer. So this plan does four things in this order. (1) It
makes **experiments the spine**: one eval entry point, a corpus per capability, a
numeric record with its noise, a number that gates each slice — and every one of those
numbers produced by the local `qwen2.5:7b-instruct` or by plain code, never by a
frontier model, with the model behind a seam so a later swap is a measured row. (2) It makes the harness **see pixels**, because every later gate needs it.
(3) It widens **what can be said** — IR v2 with a base track plus free overlays, four
new element kinds (text, block, video, solid), clip verbs, block manifests — so a model
fills in typed values and never writes HTML or coordinates. (4) It adds **measurement of
real footage** as cached analysis artifacts (shots, landmarks, matte, camera path,
depth), bound to effect parameters by code. Only then does the director loop grow from
"one decision per turn" to plan–act–look–revise, with a streaming chat on top, because a
loop is only as good as the tools it loops over. ADR 0014 holds throughout and no
superseding ADR is proposed: everything here draws, measures or composites; nothing
generates video.

---

## 1. What is built, verified

Plans 01–06 were written against older commits. Checked against `b767510`:

| Claimed "not built" in a plan | State now | Evidence |
|---|---|---|
| Tool surface, `tool_calls`, `avs tool` (05 S0–S1) | **built** | `src/core/tool.ts`, `src/tools/` (7), `src/core/tool-log.ts`, `src/cli/tool-command.ts` |
| Host caller, `# Host`, generated skills (05 S2) | **built**, and **not used by this plan** (§10 Q1) | `src/core/host-skill.ts`, `scripts/gen-skills.ts` |
| Local loop, editor pack, chat door (05 S3) | **built** | `src/core/agent-run.ts`, `decision.ts`, `src/api/run-director.ts`, `profiles/hybrid-fast.yaml:38` |
| Review loop, fix table, compare (05 S4, 03 D3 part) | **built** | `src/cli/{review,compare}.ts`, `src/shared/film-check/fixes.ts` |
| Pack evals and the staleness gate (05 S5) | **built** | `scripts/eval*.ts`, `agents/*/eval/latest.json`, `test/scripts/eval-staleness.test.ts` |
| "Show the reasoning" (05 S6) | **built** | `ui/src/components/turn-trace.tsx`, `src/api/turns-route.ts` |
| Film check (03 D1), music bed (04 F1) | **built** | `src/shared/film-check/`, `src/providers/music/ffmpeg-bed.ts` |
| `Direction` (03 D2) | **partly** — `Look` only | `src/core/direction.ts`; no `styles/` directory |
| Measurement on its row (06 S0), `avs timeline` | **built** | commits `c21573d`, `05c1765`, `30c6463` |
| Decisions as rows, chatter out of the stream, `/why` card (06 S1–S4) | **not built** | no `run_decisions`, `decide(`, `chatter(` under `src/` (grep) |
| IR v2 (02 B2, 07 S4); IR v1.5 (04 §2) dropped | **built** (S4, commit `4fbdf8a`) — the IR, `requirements/upgrade/downgrade`, ffmpeg's refusal; the browser draws all of v2 (video since S6, blocks since S5, a character since S11); compose emits v2 for a footage project, a character film, or when an edit adds a block, v1 for everything else | `src/core/timeline{,-v1,-elements,-upgrade}.ts`, `src/shared/composition/v2*.ts`, ADRs 0017–0018, `ir-compat` row in `docs/experiments.md` |
| Trim, split, reorder, replace image (04 F2, F5, F7) | **not built** | `EditOp` is five variants (`src/core/edits.ts`) |
| Review stage with a vision model (03 D4) | **not built** | no `src/stages/review/` |
| `compositions/`, `styles/`, templates (02 §4.3, 04 §5.3) | **not built** | neither directory exists |
| Eval spine: corpus table, numeric record, oracle caller, `--give`, ratcheting baseline (07 S1) | **built** (branch `s1-eval`, `df5cc60`) | `scripts/eval-corpora.ts`, `evals/edit/`, `test/scripts/eval-record.test.ts`; numbers in `docs/experiments.md` |
| Owner audit fixes (flow-fix): generic prompts, period rule only with an era, no narrator in image prompts, beats split under the shot limit, P0 shown red, words as a band, captions beside the narrator on a plate + `caption_over_narrator`, shape from the chat words | **built** (branch `flow-fix`); measurements pending — batch eval | `docs/experiments.md` "Do the prompts fit any video" |
| Supplied images (owner's flow): attached images are all used and none generated unless more are asked for; several to a beat or held with a different move; `using your N images, generating M` in the reply and the log; attachment phrases out of the topic; attached photos reach the router again (fdb5d27 regression) | **built** (branch `supplied`); end-to-end run pending — batch eval | `docs/experiments.md` "Do attached images make the film" |
| `bun run bench`, `avs bench:compare` | **not built** | named in `AGENTS.md` and `docs/experiments.md`; no such script in `package.json` |
| **07 S2** — `verify_render`, three-state evidence in `check_film` and the chat card | **built** | commit `c62df34`; `src/tools/verify_render.ts`, `src/shared/render-verify.ts`; `render-verify` 8/8, 0/4 (`docs/experiments.md`) |
| **07 S3** — pixel audit in the page, `check_film --source pixels`, `look_film` and its three sheets | **built** (sheets not yet in the chat card; reading time not built) | commit `d269cfe`; `src/shared/pixel-check/`, `src/tools/look_film.ts`; `pixels` 18/20, 0/10 (`docs/experiments.md`) |
| **07 S6** — `ingest` stage, `footage` profile, video elements from extracted frames, source audio, `avs diff`, ADR 0023 | **built** (commits `3d731f8`, `7ea282e`, `bba11b0` + the docs commit after them). 06 S1 (decision rows) was **not** built and S6 did not need it: ingest cache hits are `stage_runs.reused`; frames and extraction time are a render note in `run.log`, not yet a line of `avs timeline` | `src/stages/ingest/`, `src/providers/ingest/ffmpeg-probe.ts`, `src/stages/compose/footage.ts`, `src/shared/footage.ts`, `src/cli/film-diff.ts`; `footage` 780/780 identical, 780/780 right frame, audio 0.00 frames; native seek baseline recorded first (`docs/experiments.md`) |
| **07 S7** — `transcribe` stage, clip ops, preserve-set gate, stable-id listing, `agents/cutter`, `clip-edit` corpus; S6's leftovers (read_timeline, check_film `--source timeline`, the editor and chat routes read a v2 footage film) | **built** (commit `aa6eb17` + the docs commit after it); `clip-edit` oracle 30/30, qwen 15/15/16, then 22/23/23 once the listing names each clip's file — score gate met; collateral 5 and refused 5 (gate: 0) **missed**, recorded. Deviations: the base track ripples, so "a trim that would overlap its neighbour" cannot occur and the overlap refused is an overlay outliving its clip; `delete` always ripples; `gain` is folded into `audio`; `match_loudness` not built; parakeet-mlx and silero-vad not measured (not installed; the sidecar venv is shared with the main checkout) | `src/core/clip-ops.ts`, `src/shared/{clip-apply,clip-words,preserve-set,clip-catalogue}.ts`, `src/stages/transcribe/`, `src/providers/transcribe/`, `agents/cutter/`, `evals/clip-edit/`; numbers in `docs/experiments.md` |
| **07 S11** — Lottie adapter, SVG rig format, `CharacterElement`, `lipsync` stage with `envelope/rms`, gesture enum in the shot designer, `character.md`; first rig drawn by the builder (§10 Q3) | **built**; Rhubarb **not shipped** (its macOS release crashes under Rosetta, 0/20); `character.md` not yet loaded by the director (waits on S9's scoped references) | branch `s11-character`; `characters/`, `src/shared/composition/v2-character.ts`, `src/stages/lipsync/`; `character` 20/20, gestures 7/7 (`docs/experiments.md`) |
| **07 S5** — (a) motion graphics: `BlockManifest`, `blocks:check`, six blocks, ops `overlay`/`title`, `find_block`, `motion.md`, 12 kB pack budget, ADR 0022 | **built** (shot designer's per-beat `block?` not built — its pack is hashed and eval-gated; `overlay`/`title` not yet offered to the local 7B; `nothing_new`/`monotone_seams` still `info`) | commits `3f85fb0`, `9fbbfe0`; `compositions/blocks/`, `src/core/block.ts`, `src/shared/{overlays,composition/v2-blocks}.ts`, `src/tools/find_block.ts`; `motion` 10/10 deterministic, P0 0/10, 10/10 on screen with oracle ops (`docs/experiments.md`) |
| **07 S8** — demo blocks (`focus-zoom`, `cursor`, `callout`), sync points resolved to words, `zoom_off_target` / `cursor_size`, `capture`, `locate` (tesseract.js OCR + `agents/locator`), `demo.md` | **built, gates partly missed** (branch `s8-demo`). Not wired into a run: a demo film renders once S5's builder draws blocks (and fills `data-track`); `ocr` is a cache file, not yet a stage | `src/stages/compose/demo.ts`, `src/shared/{sync-points,demo-zoom,capture,ocr,locate,locate-model}.ts`, `src/shared/film-check/demo.ts`, `src/tools/{capture,locate}.ts`, `compositions/blocks/{focus-zoom,cursor,callout}/`; `demo` 6/15 within 2 % (gate 90 %: **missed**, edge targets), sync 0 ms, P0 0; `locate` qwen 26/26/26 of 30, text 21/25 (gate 70 % met), 1 guess a run (**missed**) (`docs/experiments.md`) |
| **07 S9** — loop v2: goal + measure, `look`, repair, ask-bounce, final gate (P0), `plan` tool, scoped references, `director: { pack, model }`, `tool_calls.repaired/measure`, `orchestrate` corpus | **built, off by default** (branch `s9-loop`, commit `abd2feb`); **ADR 0024 not written** — no arm cleared the spread, so the chat keeps the one-decision turn. Clip tasks wait for S7 | `src/core/{agent-run,agent-goal}.ts`, `src/shared/edit-repair.ts`, `src/api/film-measure.ts`, `src/tools/plan.ts`, `evals/orchestrate/`; `edit` repair 14/15/16 · bounce 15/16/17 · repair+look 12/13/15 · all three 13/14/15, `orchestrate` 3/4/4 → 2/3/5 (`docs/experiments.md`) |
| **07 S10** — turn SSE (`GET /api/turns/:id/events`, AG-UI event names), `TurnStream`, `tool_calls.why`, the turn's answer as a `reply` row, embedded run card, `stream` corpus | **built; `why` off by default** (branch `s10-stream`, commits `63553fa`, `0eef7c4`, `f2c2d8d`, `83edb96` + the docs commit). assistant-ui trialled and dropped. qwen `stream` and the `edit` `why` A/B are **pending — batch eval** | `src/api/{turn-events,turns-route,director-turns}.ts`, `ui/src/components/turn-stream.tsx`, `scripts/eval-stream.ts`; `stream` oracle 6/6, rows 9/9, replay equal (`docs/experiments.md`) |
| **07 S12** — stages `shots`, `landmarks`, `matte`; `pyscenedetect/content` + `ffmpeg/scene`, `mediapipe/tasks`, `mediapipe/selfie` + `sam2/tiny`; `analyze`, `read_tracks`; `track` profile; the `track` corpus, scorer and labeller | **built** as code + unit tests (commits `4df6b8f`, `d3b07a6` + the one after them); MediaPipe runs in a Python sidecar, not headless Chrome; selfie is the matte default (SAM 2 tiny 31–39× real time); accuracy **not measured** — no labels, owner's 10 clips awaited (§10 Q2); quiet-machine timings and SAM 1.1.0 **pending — batch eval**. Of 06 S3 only streamed sidecar stderr was built: no `stage_runs.load_ms` (load ms is in `artifacts.out`), no `track_fallback` decision key, `avs timeline --failed` does not lead with `unresolved`; `analyze` has no `what[]`; one SAM prompt per clip, not per shot; ADR 0025 left to S13 | branch `s12-track`; `src/stages/{shots,landmarks,matte}/`, `src/shared/tracks*.ts`, `sidecars/track_*.py`, `src/tools/{analyze,read_tracks}.ts`, `evals/track/`; `track` rows in `docs/experiments.md` |
| **fix-zoom** — two S9 follow-ups: `fixFor(move_imperceptible)` sizes a `motion` op's new `push` to the shot and canvas so it clears the finding (none past half the frame); `avs timeline` shows `tool_calls.repaired`/`measure` | **built** (branch `fix-zoom`) | `src/shared/film-check/fixes.ts`, `src/core/edits.ts`, `src/cli/timeline-steps.ts`; `test/shared/fixes.test.ts`, `test/cli/timeline.test.ts`; no eval (deterministic) |
| **07 S13** — (g2) `follows`, `bake` (`src/shared/bake/particles.ts`), `star-particles`, the matte sandwich (`VideoElement.matte`, `BlockElement.layer`/`tracksInMs`), clip op `effect` (`no-track`; in `CLIP_OPS` after the S7 merge), rules `effect_over_face` / `track_unresolved` / `matte_flicker`, ADR 0025; `mock/landmarks` + `mock/matte` (profile `mock-track`) | **built** as code + tests (branch `s13-particles`, commit `15ae01f` + the docs commit after it). Bake determinism, the 10-frame clear, the sandwich in Chrome and the re-style cache hit are tests; the `react` corpus (fire within ±3 frames on real clips) is **pending — batch eval** and needs reach labels. Particles are screen space (no `camera` until S14); `follows` covers hand points as a path only; the bake runs while the page is written, keyed by `blockFilesHash`, not stored as its own artifact; the local 7B is not offered `effect` (a host director or `propose_edit` stages it) | `src/shared/{bake/particles,effects}.ts`, `src/shared/composition/v2-bake.ts`, `src/shared/film-check/effects.ts`, `src/stages/compose/analysis.ts`, `compositions/blocks/star-particles/`, `scripts/experiments/react*.ts`, `evals/react/`; `react` rows in `docs/experiments.md` |
| **07 S14** — (g3) `camera` stage (`opencv/planar`: ORB + RANSAC homography per sampled frame through keyframes, re-anchoring after a lost stretch; `mock/camera`), world lock (`follows: { of: camera, as: lock }`, the bake runs in the scene and the camera path carries it to the screen; `src/shared/camera-path.ts`), `track_unresolved` for no path / camera lost, `read_tracks` camera summary; `depth` stage (`python/depth-anything-v2-small`) behind a switch (**`depth` removed 2026-12-26**) | **built as code + tests, switches off** (branch `s14-camera`). Depth spike **measured** (stable 1–2 %, person-nearer 0.49–0.52 against a 0.9 gate, 2.11 GB, nothing reads it → no profile routes `depth`). The OpenCV spike (drift ≤ 1 % on pan and shake, parallax `unresolved`) was **stopped by the owner before it ran** — **pending — batch eval**, so `profiles/track.yaml` does not route `camera` yet (`mock-track` does). COLMAP and Depth-Anything-3 not tried (owner: CPU OpenCV and one depth model). Lost frames hold the last transform rather than snapping back to screen space; the person is not masked out of the camera's features (the spike's masked arm decides it). **Owner's first VFX render fixed (V1–V4), code + tests, re-render pending:** every effect layer is drawn in its clip's rectangle on the canvas (`clipRect`, clip size via `ComposeIn.analysis.size`), so stars stay off the fill and meet the hands on screen, and the matte is exact; every hand in view pushes (`Hands`); footage is `fit: blur`; a run with no `--format` (the chat sends `auto`) takes its first clip's shape (`src/shared/footage-format.ts`) | `sidecars/track_camera.py`, `sidecars/track_depth.py`, `src/stages/{camera,depth}/`, `src/providers/{camera,depth}/`, `src/shared/camera-path.ts`, `src/shared/composition/v2-bake.ts`, `scripts/experiments/camera_{spike,depth_spike}.py`, `evals/camera/`; tests `test/providers/camera-opencv-planar.test.ts` (the row's test), `test/shared/camera-follow.test.ts`; `camera` spike rows in `docs/experiments.md` |
| **motion** — the owner's "animation did not happen" on run_mxkeuevl: (A) every shot over 4 s is ⌈d / 4 s⌉ continuous moves over its picture — push to an edge-saliency region of interest, pan, closer, pull — compose 1.2.0 (pure stages may carry a `version`; 1.1.0 split only over 9 s, the owner moved it to 4 s); the editor, titles and the retime check fold sub-shots back into their beat. (B) 2.5D parallax (**removed 2026-12-26**, ADR 0037 note): `depth` layers each supplied still (near RGBA over a Telea-inpainted far layer, edge-stretched 5%), `ImageElement.parallax` + requirement `parallax`, `browser/hyperframes` 2.6.0 slides the layers, `--profile parallax`. With i2v (ADR 0027): an animated beat's sub-shots fold back into one shot so its clip spans the whole beat (`animate.ts`); parallax skips a shot under a clip | **(A) built** (commit `67b18a2`): on run_mxkeuevl's own timeline P0 `shot_overlong` → none, focus ~65 ms an image; render **pending — batch eval**. **(B) built as code + tests, switch off** (the commit after it); ms per image and the by-eye gate **pending — batch eval**; at 4 s, 19 moves, longest 3.65 s, every film's timeline (the demo's included) deliberately changed | `src/shared/{sub-shots,saliency}.ts`, `src/stages/compose/parallax.ts`, `sidecars/track_depth.py`, `profiles/parallax.yaml`; tests `test/stages/compose-{overlong,parallax}.test.ts`, `test/shared/saliency.test.ts`, `test/stages/depth-still.test.ts`; `motion` rows in `docs/experiments.md` |
| **presenter** — the talking character of the look report Part 2, LivePortrait route (ADR 0026, superseding 0014 for talking heads): `portrait` rig kind + `avs character sheet` (FLUX.2-klein-4B, edit mode for poses), `characters/presenter`, `lipsync` provider `mlx/liveportrait` + sidecar `talk_liveportrait.py` driven by the narration's own mouth track, presenter clips as `narrator-` overlays beside the captions (16:9 and 9:16), `profiles/presenter.yaml` | **built, off by default** (branch `character`); every measurement **pending — batch eval**: install, sheet, 10 s clip timed per frame, look/lip check, whole film | `src/shared/character/{drive,sheet}.ts`, `src/providers/lipsync/mlx-liveportrait.ts`, `sidecars/talk_liveportrait.py`, `src/stages/compose/presenter.ts`, `presenter.ts` (script removed 2026-12-26, see git history); `presenter` rows in `docs/experiments.md` |
| **i2v** — image-to-video on stills (ADR 0027, superseding 0014 for motion inside a still): animate level `off | hero | all` (profile `animate:`, default `hero`; `avs run --animate`; `runs.animate` so a re-render keeps it), the `animate` shot op (a mark wins over the level; one more mark = one more clip), `video` stage + `mlx/wan2.2-ti2v-5b` (Wan2.2-TI2V-5B Apache-2.0 via `Blaizzy/mlx-video` MIT) + `sidecars/i2v_wan.py` (**both removed 2026-12-26**, ADR 0027 note), clip filled to the shot and played full frame over its still, chat words + run card with the level and estimated time; a chain ending in `none` now ships without what it could not make | **built as code + tests, falls back to the still until installed** (branch `i2v`, commit `1c18976` + the docs commit after it); every measurement **pending — batch eval**: install + conversion, one 5 s clip's time and peak memory, the quality gate, hero vs all on a 1-minute film. `MINUTES_PER_SHOT` (15) is an estimate until then | `src/shared/{animate,animate-intent}.ts`, `src/stages/video/`, `src/providers/video/mlx-wan2.2-ti2v-5b.ts`, `sidecars/i2v_wan.py`, `src/stages/compose/animate.ts`, `src/pipeline/run.ts`; `i2v` rows in `docs/experiments.md` |
| **gguf** — image-to-video from pre-quantized GGUF weights (ADR 0027, amended): `sdcpp/wan2.2-ti2v-5b-q4` behind the same `video` seam and `animate` controls — Wan2.2-TI2V-5B Q4_K_M + Wan2.2 VAE (`QuantStack/Wan2.2-TI2V-5B-GGUF`, Apache-2.0) and umt5-xxl Q4_K_M (`city96/umt5-xxl-encoder-gguf`, Apache-2.0), ~8.5 GB against the MLX path's 34 GB, run by `leejet/stable-diffusion.cpp` `sd-cli` (MIT, Metal, pinned 571e42f, `scripts/build-sdcpp.sh`); routed in every profile that routed mlx (the mlx provider stays registered); `avs doctor` names a routed provider that cannot run and why | **built as code + tests, falls back to the still until built** (branch `gguf`, commit `c6a35d8`); the build, one clip's time and peak memory, the quality gate and hero vs all are **pending — batch eval** (`i2v` rows 5–8) | `src/providers/video/sdcpp-wan2.2-ti2v-5b-q4.ts`, `scripts/build-sdcpp.sh`, `src/cli/doctor.ts` `checkAvailable`; `i2v` rows 5–8 in `docs/experiments.md` |
| **look** — the branded look of the look report Part 1: anime.js (MIT) in place of GSAP behind `window.__timeline()` (ADR 0028), a brand kit `brands/<id>.yaml` + vendored OFL Poppins/Inter read by the browser profiles, pill captions (2–4 words, the spoken word on the kit's highlight) inside a Short's safe area and beside any narrator, blocks `table-card` / `pill-tag` / `brand-plate`, a blurred fill for a picture of another shape; pills on the `ffmpeg/kenburns` path too (libass) | **built** (branch `look`: 1cfe88e, 4a40a41, 56d1303, 59de242, 6177fb9, 2618651); the whole-film look and render speed **pending — batch eval** | `compositions/runtime/timeline.js`, `src/shared/brand.ts`, `brands/neutral.yaml`, `compositions/fonts/`, `src/shared/composition/{caption-zone,caption-lines,fill}.ts`, `compositions/blocks/{table-card,pill-tag,brand-plate}/`; `look` rows in `docs/experiments.md` |
| **captions** — owner feedback on run_mxkhpf9a / run_mxkhw9gg ("highlight is bad"): caption presets `pop` / `pill` / `plate` in the kit (vivid purple #7c3aed, default `pill`), laid out once from the caption face's woff2 advances (`src/shared/font-metrics.ts`, `caption-presets.ts`) and drawn alike by libass (`\p` rounded shapes, `ass-presets.ts`) and the browser; Shorts-sized type; a mid-word cue joins its word; `bun run caption:preview` sheets in seconds | **built** (branch `captions`); the owner picks a preset from the preview sheets | `src/shared/font-metrics.ts`, `src/shared/composition/caption-{presets,preset-html}.ts`, `src/shared/ass-presets.ts`, `scripts/caption-preview.ts`; `captions` rows in `docs/experiments.md` |

Three more facts the plan leans on:

- **Uploaded video is stored and read by nothing.** `src/api/upload-kinds.ts` accepts
  `.mp4/.mov/.m4v/.webm` and says so in its header: "supplied clips are a stage that
  does not exist".
- **`stt` cannot transcribe.** `SttIn.text` is required (`src/stages/stt/schema.ts`): it
  aligns known words. Footage needs words nobody wrote.
- **The sidecar environment already has OpenCV** (`sidecars/requirements.txt`:
  `opencv-python==5.1.0.95`, `numpy`, `torch`); it has no MediaPipe. Apple Vision is on the machine and is **not** open
  source, so under the strict rule it is not a provider here (§9.1).

---

## 2. The thesis: what "the harness" is here, and its gaps

| Part | What it is today | Gap that blocks the owner's goals |
|---|---|---|
| **Vocabulary** — what can be said | `Timeline` v1 (stills, word cues, audio tracks); five ops on one shot each | No clip, no layer, no block, no text element, no audio in/out-point. "Put B after A" is unsayable. This is the largest gap and no model closes it. |
| **Tools** — what can be done | `read_timeline`, `check_film`, `probe_video`, `propose_edit`, `render`, `redo_stage`, `generate` | Nothing looks at a frame. Nothing lists blocks. Nothing ingests footage. Nothing verifies a render against what was asked. |
| **Packs** — what the model is told | four packs, hashed into `artifactId` (stage kind), gated by `agents:check` | One film type. No reference per kind of film; no byte budget, although a 7B loses the top of a prompt past its window (`docs/experiments.md`, context-window section). |
| **Loop** — who decides when to stop | `direct()`: ≤ 6 calls, a successful mutation ends the turn, "done" without an act is refused | Cannot take two steps, cannot look at the result of its own change, cannot revise. Small slips are refused, not repaired. |
| **Checks** — what refuses | `checkOp`, strict `Timeline` parse, `contractProblems` (regex), 16 film rules over the Timeline and the HTML | No check reads pixels: the renderer's own version note says the HTML "had never been rendered". Thirteen of sixteen rules have no mechanical fix, several "need IR v2" (`fixes.ts`). |
| **Evals** — what measures | one frozen corpus of 20 utterances; pack-obedience over `llm_calls`; `latest.json` staleness gate | One corpus, noise of ±2 cases unhandled in the record, the model fixed by the pack (`pack.model.id`), the score a string, `scripts/eval.ts` an `if/else` on agent id. Not runnable "against any model". |
| **Record** — what is findable | `artifacts`, `stage_runs`, `llm_calls`, `tool_calls`, `edit_nodes`; `avs timeline` joins them | Decisions still live in a disposable log (plan 06 S1–S3 owed). A turn's steps are in memory and polled. |
| **Model seam** | `Provider` per stage via profiles; `direct()` takes `model` as a parameter | The director's model is named in the pack, not the profile. A swap is an edit to a hashed file, not a measured profile line. |

The evidence that this table, not the model, is where the work is: 30 / 15 / 85 % from
one 7B by wording; 35 → 80 % from one missing schema field; 73 → 100 % from one
misrouted corpus — the same model every time (`docs/experiments.md`). Both reference products agree by
construction — neither calls a model to orchestrate; both are a contract, a tool surface
and checks **[HF §C] [OM §C]**.

**One rule carried into every section below:** a model picks names and fills typed
values. It never emits coordinates, HTML, ffmpeg arguments or a Timeline. Code computes,
repairs, refuses and has the last word. (`src/core/edits.ts` header; ADR 0016.)

---

## 3. The experiments layer

### 3.1 Decisions

**E1. One entry point, a table instead of an `if`.** `bun run eval <corpus>` stays.
`scripts/eval.ts` loses its `if/else` and reads a table in `scripts/eval-corpora.ts`:
`{ id, capability, kind: "exact" | "sampled", run(opts) → EvalScore }`. The two existing
runners (`eval-editor.ts`, `eval-packs.ts`) become its first two rows unchanged. *Why:*
adding a capability must be adding a row, and today the third corpus would be a third
branch.

**E2. The record is numbers, with its noise in it.** `EvalResult`
(`scripts/eval-record.ts`) gains `passed`, `total`, `runs`, `min`, `median`, `max`,
`model`, `profile`, `wallMs`, and `remaining: string[]` — what this number does **not**
establish **[OM §E.10]**. `score` stays as the printed form. A `sampled` corpus runs
three times by default; an `exact` one (frame hashes, geometry) once. *Why:* the repo
already measured that 70, 80 and 85 % are one number (`docs/experiments.md`, "How noisy
is the editor eval"), and the record still stores a single score.

**E3. "Better" means outside the spread.** A change is recorded as an improvement only
if the new **min** exceeds the old **max**. Otherwise the row says `no change`. Code
prints the verdict; nobody argues it.

**E4. The model is a parameter; today it has one value.** `--model <id>` overrides the
pack's model for the run and `--profile <id>` picks stage providers; the record carries
which. Every number in this plan is recorded with `qwen2.5:7b-instruct`. *Why keep the
flag:* the owner will swap models per capability later, and that must be a row produced
by this same harness, not a belief. Nothing may depend on which model is behind it.

**E5. A baseline that only ratchets.** `evals/<corpus>/baseline.json` holds the accepted
record. `bun run eval <corpus> --accept` replaces it and refuses a regression (min below
the baseline's min) without `--force "<reason>"`, which is written into the file
**[HF §E.10]**. Agent packs keep `agents/<id>/eval/latest.json` and its staleness gate;
the baseline adds the hash of the corpus file, so editing a corpus also goes stale.

**E6. Corpora live in `evals/<corpus>/`**: `cases.jsonl` (or `.ts` when a case is a
predicate, as today), `fixtures/` (clips, timelines, screenshots), `README.md` saying how
the cases were chosen. Clips stay out of git above 5 MB; the README records their sha256
so a missing fixture fails loudly.

**E7. What runs where.** `exact` corpora that need no model and finish in seconds run as
tests inside `bun run check`. `sampled` corpora need Ollama and minutes; they are not in
`check`, and what `check` enforces is staleness, as now. Do not add a model call to the
pre-commit hook.

**E8. The row.** Every slice ends with a row in `docs/experiments.md`. The eval prints
it ready to paste: `date · corpus · model · change · before (min/med/max) · after ·
verdict · remaining`. Failures are rows too.

**E9. An oracle before the model, always.** The question "are the tools wrong, or is
the 7B weak?" used to be answered with a frontier host. It is now answered locally, in
three steps, before any 7B number is read:

1. **A scripted oracle caller.** Every case in a corpus ships with a reference answer
   written by a person (`evals/<corpus>/oracle.json`). `bun run eval <corpus> --caller
   oracle` plays those answers through the *same* tools, `checkOp`, preserve-set gate
   and predicates the model faces — the answers-from-a-file runner already exists
   (`scripts/experiments/host-ops-eval.ts`); it is renamed and pointed at hand-written
   answers. **The oracle must score 100 %.** Anything less is a bug in a tool, a schema
   or a predicate, and it is one of three kinds this repo has already shipped: an
   unsayable schema (35 %), a predicate that punished the honest answer (case 19), a
   misrouted corpus (73 %).
2. **A sayability test.** Every oracle answer must be expressible under
   `decisionSchema` or filled by `INJECTED` — `test/core/decision-covers-tools.test.ts`
   extended from "every required argument" to "every reference answer". Exact, in
   `bun run check`.
3. **Ablations that name the failing layer.** The same corpus, same model, one thing
   given away at a time: `--give tool` (the loop names the tool, the model fills
   arguments), `--give target` (ids resolved by code), `--no-examples`. The difference
   between rows says whether the loss is in choosing, in pointing or in the pack — and
   every failure is counted by code into a closed list: `refused`, `wrong-target`,
   `asked-when-clear`, `shotgun`, `empty`.

**E10. No scorer is a model.** Every gate below is a predicate, a hash, a geometry
check or a measurement against hand labels. Where a judgement by a model is ever
needed, it is `qwen2.5:7b-instruct` behind the same seam, and its agreement with hand
labels is measured before its verdicts count.

**E11. How a 7B gate is set.** Measure the baseline first (five runs, so the spread is
known). The gate is the new **min** above the baseline's **max** (E3), plus an absolute
floor only where this repo's own 7B evidence supports one. That evidence: a closed op
vocabulary with worked examples scored 85 % in one constrained call and 70–80 % through
the shipping loop, and those are "one number, not three" with a spread of about two
cases in twenty (`docs/experiments.md`). So the floor for a comparable closed vocabulary
through the loop is a **median of 70 %**, and no floor is set for anything the 7B has
never been measured on — multi-step direction above all (ADR 0021: "open-ended
direction is unmeasured"). There the gate is relative, plus deterministic properties
that code enforces.

### 3.2 Corpora, baselines and gates

"Baseline" is today's number where one exists; where the capability cannot be expressed
today it is zero **by construction**, and the slice's first act is to run the corpus and
record that zero.

| Corpus | Capability | Cases | Scored by | Baseline today | Gate |
|---|---|---|---|---|---|
| `edit` (exists) | shot edits | 20 → 40 utterances, one film; predicate 19 fixed to accept a question | `checkOp` + predicates | 14–16/20 through the loop (two runs, spread 2) | oracle 20/20; min never below baseline min; median ≥ 14/20 |
| `render-verify` | render matches what was asked | 8 seeded broken renders (truncated, wrong fps, silent, undecodable tail, wrong size) + 4 good | detected / missed / false alarm | measured in S2 (what `probe_video` + `check_film` catch) | 8/8 caught, 0/4 false |
| `pixels` | seeing the film | 20 compositions with one seeded fault (clipped caption, low contrast, text off frame, overlap, blank span) + 10 clean | detection rate, false positives | measured in S3 with today's timeline-only check | ≥ 18/20, 0/10 false |
| `ir-compat` | IR v2 changes no existing film | every compose artifact in the manifest + the demo fixture | `artifactId` equal before/after; `upgrade(v1)` has zero requirements | — | 100 % |
| `motion` | motion graphics | 10 briefs (title, list reveal, stat, quote, chart, lower third…) | block determinism (frame hash twice), pixel findings per film, share of briefs where the named block is on screen at its sync point | stills + Ken Burns on the same briefs: `nothing_new`/`monotone_seams` on every film | 100 % deterministic; P0 = 0; ≥ 9/10 on screen |
| `footage` | footage in the renderer | 5 phone clips: 30 fps, 60 fps, variable frame rate, rotated, sparse keyframes | share of frames byte-identical across two renders; audio offset in frames; seconds of render per second of film | native `<video>` seek, measured first | 100 % identical; ≤ 1 frame; s/s recorded |
| `clip-edit` | editing across videos | 30 instructions over 2–3 clips (splice, trim, reorder, picture-in-picture, cut fillers, match loudness) | resulting Timeline equals the expected one, by predicate; collateral changes outside the named clips | 0/30 by construction | oracle 30/30; qwen median ≥ 21/30 and min ≥ 18/30 (the 70 % floor and its spread, E11); collateral 0; `refused` 0 |
| `demo` | product demos | 5 walkthrough briefs with screenshots and click targets | zoom centre within 2 % of target **[HF §B]**; cursor 4–7 % of frame; pixel findings | 0 targets (stills cannot zoom to a point) | given a click point: ≥ 90 % within 2 % (exact geometry); P0 = 0. `locate` by qwen: baseline measured in S8, then median ≥ 70 % of text-labelled targets, a miss must be a question, never a guess |
| `character` | character explainers | 20 narrated sentences; 6 gestures | mouth-open change against loudness, lag in frames; gesture starts within ±3 frames of its cue; frame twice identical | none | lag ≤ 2 frames on ≥ 18/20; 100 % deterministic |
| `track` | analysis accuracy | 10 phone clips, hand-labelled frames (§5.5) | fingertip error as % of frame width; matte IoU; marker drift in px; share of frames `measured`; s per s of footage; peak memory — **per provider** | none | fingertip median ≤ 2 %; IoU ≥ 0.90; drift ≤ 1 % of width over 5 s; analysis ≤ 2× real time |
| `react` | effects that react | 5 clips with a labelled "reach" frame | effect fires within ±3 frames; particles inside the reach radius have left it 10 frames later; a re-style is a cache hit on every analysis artifact | none | 5/5; 100 % cache hits |
| `orchestrate` | the loop | 15 multi-step tasks (make-and-fix, edit-until-clean, combine-two-clips-and-title) + 5 opposed bias-probe briefs **[OM §D]** | end state by predicate (P0 = 0, render verified, findings fell); turns that claim success while a relevant check is `not_run`; rounds; wall time | today's loop with qwen, five runs (multi-step tasks are 0 by construction; the single-step subset is the real baseline) | oracle 15/15; qwen min above the baseline's max; no absolute floor (E11); false success claims 0; no film left with more findings than it started with |
| `stream` | streaming chat | 6 recorded turns replayed | every `tool_calls` row appears as an event, in order; reload renders the same list from rows; first event ≤ 500 ms after the call starts | polling at 400 ms, steps not durable | 100 % of rows; reload equal |

---

## 4. Capabilities

Order of building (reasons in §7): seeing → IR v2 → **(a)** blocks → **(d)** footage and
clip verbs → **(b)** demos → **(e)** loop → **(f)** streaming → **(c)** characters →
**(g)** VFX.

### 4.0 Two foundations every capability needs

**F-see: a pixel check and a look tool.** *Seam:* tools + `src/shared/film-check/`.

- An audit that runs inside the page the renderer already opens (`browser-page.ts` has
  `rect()` and `style()` for exactly this): text overflow and clipping, element outside
  the canvas, overlap of text with text, contrast (WCAG ratio, with a suggested colour),
  reading time measured on what is drawn. Each finding carries element id, time and box.
  A fault seen at one sample is `info`; one held across samples gates **[HF §C]**.
- `check_film` gains `source: "timeline" | "pixels"` and three-state evidence per rule:
  `passed | failed | not_run` **[OM §C.8]**. A rule that could not run is never `passed`.
- New tool `look_film`: writes three contact sheets (one frame per shot, a strip across
  each seam, the same frames at phone width) and returns paths plus element boxes
  **[HF §C]**. Read-only, `costs: "ms"`, `local: true`. The 7B is text-only: it gets the
  boxes and the numbers. The sheets are for the person, in the chat card.
- New tool `verify_render`: the expectation (size, fps, duration, audio policy) is fixed
  from the Timeline **before** rendering and compared after a full decode and three
  seeks; output lists `remaining` **[OM §E.2]**.
- If code is copied from HyperFrames' `*.browser.js` audits (Apache-2.0): keep the
  licence text and state origin and changes in each file. Recommendation: write ours
  against `CompositionPage`; the audits are small and theirs assume their runtime.

**F-ir: Timeline IR v2.** *Seam:* renderer (ADR 0005). Plan 02 §3 is adopted with three
amendments; plan 04's v1.5 is dropped, because none of it was built and v2 is now needed
whole.

1. **A base track plus overlays.** `SegmentV2.shots` stays as designed: abutting, never
   overlapping, so the narration cursor in `compose/build.ts`, the shot catalogue and
   every existing edit keep working. A new `SegmentV2.overlays: Element[]` holds
   elements with **absolute** times and a `z` above the base. *Why:* a
   picture-in-picture or a particle layer spans shots; plan 02's shot-relative elements
   cannot hold it, and a free multi-track timeline would throw away the abutting
   invariant that keeps captions aligned.
2. **Two more element kinds.**
   `VideoElement { assetId, inMs, rate (0.25–4), fit, keepAudio }` and
   `BlockElement { blockId, params: Record<string, string | number | boolean>,
   sync: Record<string, ms>, tracks: Record<string, assetId> }`. A shot's base element
   may be an image (today), a video or a block.
3. **Linked audio.** A video with `keepAudio` yields an `AudioTrackV2` with
   `role: "source"` and `linkId` = the element id, so moving or trimming one moves the
   other. `AudioTrackV2` keeps plan 02's `inMs`/`outMs`/fades.

Unchanged from plan 02: the `version` union, `upgrade()`, `requirements()`,
`ffmpeg/kenburns` refusing a timeline it cannot draw, compose emitting v1 for a run that
needs nothing v2 adds (so every existing `artifactId` survives — the `ir-compat` gate).
Names to claim in `docs/SCHEMAS.md` before writing: plan 02's list plus `VideoElement`,
`BlockElement`, `Overlay`.

### 4.1 (a) Motion graphics

- **Seam:** renderer + a block directory. **IR:** `BlockElement`, `TextElement`,
  `Transition`.
- **Blocks.** `compositions/blocks/<id>/{block.yaml, block.html}`. The manifest is typed
  variables with a role (content / style / layout), range and default; `syncPoints`
  (named cues); `duration {min,max}`; `canvas`; tags; optional `follows` (§4.7) and
  `bake` (§4.7) **[HF §E.7] [OM §E.5]**. `block.html` is a `<template>` with a `.clip`
  root that adds tweens to the paused timeline it is given — plan 04 §5.3's `mount()`
  contract. Discovered like packs, not registered: `bun run blocks:check` (a gate)
  parses every manifest, runs `contractProblems`, renders 2 s twice and compares frame
  hashes, and fails a variable the HTML reads and the manifest does not declare.
- **First set (six):** title card, lower third, list reveal, stat counter, quote, simple
  bar chart. Port from HyperFrames where one fits (Apache-2.0; keep `LICENSE`, state
  origin and changes per file; **vendor every script and font** — their blocks load
  GSAP and fonts from CDNs, which `contractProblems` rightly refuses **[HF §E.7]**).
  Skip shader, WebGPU and `data-vfx-chain` items **[HF §F]**.
- **Tools:** `find_block` (query + role → ≤ 5 manifests, `local: true`); ops
  `overlay { block, at, seconds, params }` and `title { shot, text, as }` on `EditOp`,
  refused by `checkOp` when a param is out of range or the block does not fit the
  canvas.
- **Packs:** `agents/shot-designer` gains a per-beat `block?` choice from an enum of
  ids; `agents/director/references/motion.md` — numbers for adjectives and a banned
  defaults list **[HF §E.9]**, rewritten short. `agents:check` gains a byte budget per
  pack and "every tool and block a pack names exists" **[HF §C]**.
- **Film rules:** `nothing_new` and `monotone_seams` leave `info` and become real
  (`rules.ts` already reserves them).
- **ADRs:** write 0017 (IR v2, as amended above) and 0018 (own renderer, plan 02's
  draft) to disk; new **0022 — Blocks: parameterised compositions a model fills and
  never writes**.

### 4.2 (b) Product and demo videos

- **Seam:** blocks + footage. **IR:** nothing new.
- **Block set:** zoom-follow cursor (screenshot or recording, click points as
  variables, one `syncPoint` per click), focus zoom, callout circle, arrow, device
  frame, highlight, typed prompt **[HF §B] [OM §B2]**.
- **Inputs:** screenshots (already an upload kind) or a screen **recording** — which is
  footage (§4.4) with a click list. For a **web app**, a `capture` tool scripts the walkthrough with
  Playwright — already a dependency — and writes frames plus an events file (cursor
  path, clicks, element boxes, times), so click points are exact rather than detected
  **[OSS §9]**. Recording a human in a native app stays out of scope: ingest a file
  from any recorder.
- **Tool `locate`:** HyperFrames narrows a point with a numbered grid read by a vision
  model **[HF §B]**. `qwen2.5:7b-instruct` cannot see, so ours is built for a text
  model: a local OCR pass over the screenshot (an `ocr` analysis stage; `tesseract.js`,
  Apache-2.0, in the page already open, with RapidOCR as the measured alternative once
  its model licence is checked **[OSS §10]**; cached like every other analysis artifact) yields labelled boxes; the 7B
  picks **one id from that closed list** for "the Export button" — the shape of task it
  scores 70–85 % on — or asks. An unlabelled target (an icon) is a click point the
  person gives; the block takes points either way. A local open-source vision model is
  a later provider behind the same tool, adopted only on a `demo` row.
- **Sync:** compose resolves each `syncPoint` to the start of a narration word from the
  `stt` timings, so a click lands on the word that names it.
- **Packs:** `agents/director/references/demo.md` (real UI only; establish → isolate at
  1.6–2× → return; camera moves 0.4–0.6 s then holds **[HF §B]**) and the truth rule: a
  screenshot proves a screen exists, not that a result changed **[OM §B2]**.
- **Film rules:** `zoom_off_target`, `cursor_size`.

### 4.3 (c) Character explainers

- **Seam:** renderer + a block kind. **ADR 0014 holds:** drawn and rigged, never
  generated. Cloud lip-sync and avatars are generative video and a paid API: forbidden
  twice **[HF §E.8]**.
- **Step 1, the import path (1 day):** a Lottie seek adapter in the page (`dotlottie-web`,
  MIT, vendored — `lottie-web` has had no push in fifteen months **[OSS §2]**). Prove it on one walking mascot. Determinism test first: frame n twice.
- **Step 2, our rig:** `characters/<id>/{rig.svg, rig.yaml}` — parts with pivots, named
  poses, gestures as keyed states over time, eased by code with offsets between parts
  **[HF §B, character.md]**. A `character` block takes `pose: [[t, name]…]`,
  `gesture: [[t, name]…]` and a mouth track.
- **Lip-sync is a stage, `lipsync`, with a baseline and a provider.** Neither reference
  has a local one. The **baseline** is ours and free: mouth openness (four levels) from
  the narration's loudness envelope at canvas fps, closed at word gaps from the `stt`
  timings — a pure function (`envelope/rms`). The **first real provider** is Rhubarb
  Lip Sync (`rhubarb/pocketsphinx`; MIT, bundled recogniser permissive; a subprocess,
  no model in memory): WAV plus the known text in, six to nine timed mouth shapes out
  **[OSS §1]**. It ships only if it beats the envelope on the `character` corpus by more
  than the spread. A third, later: phoneme timings straight from Kokoro — whether the
  MLX path exposes them is unverified, and `sidecars/mlx_tts.py` exposes none today.
- **The rig math** may be taken from `pose-animator` (Apache-2.0: keep the licence,
  state changes). Rive is not adopted: the runtime is MIT, the editor that makes its
  files is proprietary (§9.1).
- **Who chooses gestures:** the shot designer picks a gesture **name** per beat from an
  enum; compose places it on the cue word. No coordinates.
- **Packs:** `agents/director/references/character.md`.
- **Open:** who draws the first rig (§10 Q3).

### 4.4 (d) Natural-language editing of arbitrary and multiple videos

- **Seams:** two new stages, the renderer, the edit vocabulary.
- **Stages** (both via `bun run gen:stage`):
  - `ingest` — one unit per supplied clip, input `{ path, sha256 }`; provider
    `ffmpeg/probe`; out `{ durationMs, fps, vfr, width, height, rotation, hasAudio,
    audioPath? }`. This is what turns an upload into something hashed. No transcoding.
  - `transcribe` — words nobody wrote. Provider `mlx/whisper-small` in transcription
    mode (second provider on a new kind, because `SttIn.text` is required and widening
    it would change every existing `stt` input hash). `parakeet-mlx` (Apache-2.0 code, weights CC-BY-4.0 —
    attribution required) is a candidate to measure, not a default; whether it keeps
    "um" and "uh" is unverified **[OSS §8]**. `silero-vad` (MIT) is the check on silence
    when the audio is noisy.
- **A footage project.** A run whose fixture has clips and no topic: `script`, `beats`,
  `tts`, `image` are routed to `none` (already a legal terminal), `compose` lays the
  clips end to end on the base track, and the film is editable from there. A profile,
  not a code path.
- **Renderer.** Chrome never plays or seeks the file: a browser `<video>` seek is not
  frame-exact, which breaks this repo's determinism rule. ffmpeg extracts the needed
  range at canvas fps into scratch (`runs/<id>/frames/<asset>/`), and the frame loop
  swaps the right image in before each screenshot **[HF §E.1]**. `FrameSource` gains
  one hook; `browser/hyperframes` → 2.0.0. Source audio joins `audio-graph.ts` with
  `atrim`. Cost to state plainly: about 300 KB a frame at 1080p, so a minute of footage
  is ~0.5 GB of scratch; extract only what the Timeline uses, at the render `scale`.
- **Ops** (on `EditOp`, each previewed, refused on overlap or overrun, undoable through
  the existing edit graph) **[HF §E.2] [OM §E.1]**: `trim { clip, edge, toMs }`,
  `split { clip, atMs }`, `move { clip, after }`, `delete { clip, ripple }`,
  `speed { clip, rate }`, `place { asset, over, rect, fromMs, seconds }`
  (picture-in-picture is a placed overlay; `rect` is a **named** slot —
  `bottomRight`, `left50` — never numbers), `transition { into, kind }`,
  `gain { clip, db }`, `match_loudness { clips, lufs }`, and
  `cut_words { clip, remove: range | "fillers" | "silence>N" }` compiled from the
  transcript, refused inside a word.
- **A preserve-set gate.** After every edit, diff the Timeline before and after; any
  change outside the clips the ops name is a refusal **[OM §E.3]**. This is the failure
  a 7B is most prone to and it is pure arithmetic to catch.
- **Tools:** `read_timeline` gains a stable-id listing of clips and overlays (the model
  never guesses a target **[OM §B4]**); `ingest`; `transcript`; `propose_edit` takes the
  new ops and stays atomic (all or none).
- **Packs:** a second pack, `agents/cutter`, for clip ops on footage; `editor` keeps
  shot ops on generated films. **Code picks the pack** from whether the Timeline has
  video on its base track. *Why:* thirteen ops in one enum is the open vocabulary that
  scored 30 %; two closed ones are each the size that scored 85 %. This is a hypothesis,
  so `clip-edit` runs it both ways once.
- **Frame diff:** `avs diff <a> <b>` — per-frame hashes (`ffmpeg -f framemd5`) and SSIM
  (ffmpeg's filter), cuts missing and extra **[HF §E.10]**. It is the scorer for
  `footage` and the instrument for every renderer change after it. (`avs diff-prompts`
  exists and is unrelated.)
- **ADRs:** new **0023 — Supplied footage is a first-class source**, extending 0014: it
  rules out generating video, not using a clip someone has (`upload-kinds.ts` already
  says this in a comment; the ADR makes it a decision).

### 4.5 (e) The orchestrator loop

- **Seam:** `src/core/agent-run.ts`. No framework (ADR 0013's surviving clause).
- **What changes.** ADR 0016 says "a successful mutation ends the turn, because a turn
  is one decision", and the reason is recorded: "slow it down a bit" staged four edit
  chains. That reason stands; the rule is too blunt for "make it, check it, fix it". The
  replacement keeps the protection and names the condition:
  1. A turn may hold a **goal with a measure** that code computes (P0/P1 counts, a
     corpus-style predicate, `verify_render`).
  2. Each round the model gives exactly one action: `tool`, `look`, `ask` or `done`
     **[HF §C, the `auto` pattern]**.
  3. After a mutation the next action must be a `look`; a second mutation is legal only
     if the measure **fell**. Otherwise the turn ends with what was staged. The
     four-chains trace becomes a test.
  4. **Repair before refuse.** Code fixes small slips before `checkOp` judges — a shot
     index for an id, seconds a hair under the floor, a near-miss enum — and records
     each repair on the `tool_calls` row. Refusals stay typed and are fed back.
  5. A **final gate in code**: anything still failing a P0 is taken off; the reply says
     what was measured, what was only looked at and what was `not_run`.
  6. Bounds: rounds (default 8), wall time, and the existing minutes budget. Rendering
     more than once in a turn needs a budget the person set ("up to two renders").
- **Planning** is a tool call, `plan { steps: enum[] }` (read-only, ≤ 5 steps), so it is
  a `tool_calls` row and a stream event with no new table.
- **Context:** the loop loads only the references the scope needs, from a table in the
  pack's front matter (`scope → references`) **[OM §C.2]** — data the loop applies, not
  advice the model follows.
- **Model seam:** profiles gain `director: { pack, model }` (the string form still
  parses). `direct()` already takes `model` as a function, which is the seam: a different
  model later is a second adapter beside `localModel` and a profile line, built on the
  day the owner swaps and not before (ADR 0011). Until then one value: qwen.
- **No sub-agents.** One heavy model is resident at a time; the director reaches stage
  agents only through `generate` and `redo_stage`, as now.
- **ADR:** new **0024 — A director turn may take several steps under a measure that
  must fall**, superseding that one clause of 0016. Written only after the experiment:
  on `edit`, one-shot against +repair against +repair+look; on `orchestrate`, multi-step
  tasks solved. If neither clears the spread, the ADR is not written and the loop stays.

### 4.6 (f) Streaming chat UI

- **Seam:** `src/api/` + `ui/`. Today `ThinkingTurn` polls `/api/turns/:id` every
  400 ms and its own comment gives the premise: a turn is seconds long with four
  updates. Under §4.5 a turn is minutes with a render inside it; the premise is gone.
- `GET /api/turns/:id/events` (SSE, the pattern `/api/runs/:id/events` already uses):
  `plan`, `call` (tool, args summary), `result` (ok or refusal code, ms, the numbers),
  `say` (the model's one-sentence reason as it generates), `run` (a run id — the
  existing run card is embedded, not re-implemented), `done`.
- **Reasoning.** The decision schema gains a leading `why` string (≤ 200 characters),
  streamed as it arrives and stored in a new nullable `tool_calls.why` column so a
  reload replays from rows (ADR 0010). A 7B has no hidden reasoning to show; this is
  what it can honestly give. Whether `why` helps or hurts the usable rate is measured on
  `edit` before it ships — a field that moves the number is a harness change.
- UI: one `TurnStream` component replacing `ThinkingTurn`; each call a row that expands
  to args and result; `TurnTrace` stays as the after-the-fact reader of the same rows.
- Plan 06 §7's ruling stands: the run card and the turn are not merged.

### 4.7 (g) VFX on real footage

Analysis is measurement, not generation; ADR 0014 holds. Everything here is local.

**Stages.** Each measurement is its **own stage kind**, because a stage has one output
shape and its providers are interchangeable alternatives — which is exactly what lets
the `track` corpus compare two open providers through one harness. All take
`ingest` upstream; all are keyed by clip hash + provider version + params, so a re-style
reuses every one.

| Stage | Artifact (`out`) | Candidate providers (measure, then default) | Notes |
|---|---|---|---|
| `shots` | cut times, and which shots resume an earlier setup | `pyscenedetect/content` (BSD-3-Clause) · `ffmpeg/scene` as the no-install fallback | Tracking restarts per shot **[HF 2b] [OSS §8]** |
| `landmarks` | JSON: per sampled frame, hands (21 points, side, confidence), body pose, face box; `status: measured \| unresolved` per frame | `mediapipe/tasks` (Apache-2.0; run in the headless Chrome the renderer already opens, no Python) · `rtmlib/wholebody` (Apache-2.0 code; RTMPose weights unchecked) as the second | A hand landmarker "loses a fist, a hand seen from behind or one moving fast" **[HF 2b]** — back the wrist with pose. MediaPipe's task-model licences are taken from a report, not re-read: verify before S12 |
| `matte` | 8-bit grey mask video + per-frame coverage; optional background plate | `mediapipe/selfie` (first pass, coarse edges) · `sam2/tiny` (Apache-2.0 code **and** checkpoints; prompted once from the pose, propagated through the shot) · `rembg/u2net-human` only as a comparison | SAM 2 is the only permissive option with temporal propagation **[OSS §5]**; its speed on MPS is unmeasured. u2net: ~2 fps at 1080p on CPU and flickers **[HF 2b]**. Never RobustVideoMatting (GPL-3.0) or MatAnyone (non-commercial) |
| `camera` | per frame, a 3×3 homography to the shot's anchor frame, inlier ratio, residual px; `unresolved` with a reason when weak | `opencv/planar` (ORB + RANSAC, background features only — the matte masks the person out) | From OpenMotion's `register_motion.py` / `measure_motion.py` (Apache-2.0, ~150 lines each; if copied, keep the licence and state changes) **[OM §E.6]**. OpenCV is already in the sidecar env |
| `depth` | relative depth, sampled (e.g. 5 fps), 16-bit | `coreml/depth-anything-v2-small` (code, weights and Apple's conversion all Apache-2.0) · `torch/video-depth-anything-small` as the measured upgrade (~7 GB, so `heavy`) | **Small only** — Base and Large of every Depth Anything family are CC-BY-NC **[OSS §7]**. Spike first, as plan 02 B6 required |

Sidecars follow ADR 0002 (batch JSONL). `ramGB` comes from a measurement, not a guess.
Analysis runs at reduced resolution (720p long edge) and is upsampled in the page.

**What `camera` can and cannot do — said plainly.** A homography locks an element to a
distant or flat background through pans, tilts and hand shake. It is not a 3D camera
solve: with strong parallax (walking past near objects) it will report `unresolved`, and
the effect falls back to screen space with a finding that says so. A true solve is
not built until one passes the drift gate: S14's spike tries COLMAP (BSD, CPU) and
Depth-Anything-3 Small (Apache-2.0 weights; pose and depth in one pass) on the same
clips **[OSS §6]**, and only a pass brings in `three.js` (MIT) as a 3D layer. Until
then particles are a 2D canvas under a homography, which needs no WebGL capture.

**Binding effects to tracks: `follows`.** A block manifest declares which parameters
follow something — `of`: `hand.R.index`, `palms.gap`, `face`, `camera` — and in what
shape — `as`: `path`, `peak`, `away`, `gap` **[HF §E.6]**. Compose resolves them to
analysis asset ids in `BlockElement.tracks`. The model picks the effect and its words.

**Reactive effects are baked, not simulated in the page.** "Reach out and the stars
scatter" is stateful, and a page whose frame n depends on frames before it breaks the
contract. So a block may name a `bake`: a pure function in `src/shared/bake/`
`(tracks, params, seed, fps) → positions per frame`, run at render-prep, stored as an
artifact, and drawn by a canvas block that only reads frame n. Deterministic by
construction and testable with no browser.

**World lock and occlusion.** Particles live in the shot's anchor-frame coordinates;
each frame's homography carries them to the screen. Draw order: footage → elements
behind → the person (footage through the matte) → elements in front **[HF 2b]**.
Version one assigns each particle `behind` or `front` at seed; with a `depth` artifact
the comparison is per particle.

**Tools:** `analyze { clip, what[] }` (`costs: "minutes"`, not local — the director
proposes, a person sees the cost), `read_tracks` (summary: where the hands are when,
reach moments, share resolved).
**Ops:** `effect { block, clip, fromMs, seconds, params }`, refused when a `follows`
has no resolved track.
**Film rules:** `effect_over_face` (more than half the head covered), `track_unresolved`
(reported, never silent), `matte_flicker`.
**ADR:** new **0025 — Measurements of footage are artifacts; effects bind to them by
code**.

### 4.8 The accuracy corpus for (g)

`evals/track/`: ten phone clips, 5–10 s each, chosen to break things — a fist, a hand
behind the body, fast motion, a held object, low light, a second person, a pan, hand
shake, a walk with parallax, a locked-off shot. Labels, per clip: fingertip and wrist on
20 frames; a person mask on 5; four background points on 10 (for drift). That is 200
point frames and 50 masks to start — about two hours of labelling with a click page —
not the 500 per provider that would be ideal. The README states the count, so a result
is read with its size. Measured per provider: error, IoU, drift, share `measured`,
seconds per second of footage, peak memory (`footprint`, not `ps` — `CLAUDE.md`).

---

## 5. Observability each slice needs

All of it builds on `avs timeline` and the tables it joins. Two items from plan 06 are
prerequisites and are not re-planned here: **06 S1** (decisions as rows) before S6, and
**06 S3** (sidecar chatter streamed) before S12.

| Slice | What must be findable afterwards | Where |
|---|---|---|
| S1 | which model, profile and corpus hash a score is about | `EvalResult` fields; the experiments row |
| S2–S3 | per rule: `passed / failed / not_run`; the sheet a finding was seen on | `check_film` output; `avs timeline` shows a `check` step with counts and the sheet path |
| S4 | the IR version and `requirements()` of a compose artifact | `artifacts.out`; `avs trace --unit compose` |
| S5, S8 | which block, which params, which sync word | in the Timeline (so in `artifacts.out`); `RunDecisionKey` += `block_chosen` |
| S6 | frames extracted, seconds per second, cache hits on `ingest` | `stage_runs`; a `footage` line in `avs timeline` |
| S7 | every op with its preserve-set verdict; repairs | `edit_nodes`, `tool_calls` |
| S9 | plan, each round's action, repairs, the measure before and after, why the turn ended | `tool_calls` (+ `repaired`, `measure` columns); `avs timeline` already prints director turns ahead of the run they caused |
| S10 | the same rows, live | SSE reads what the table gets |
| S11 | mouth track and gesture cues as artifacts | `artifacts` |
| S12–S14 | per analysis: provider, share `measured`, residual, load ms, peak memory; `unresolved` with its reason; cache hit on re-style | `artifacts.out`, `stage_runs.load_ms`; `RunDecisionKey` += `track_fallback`; `avs timeline --failed` leads with the first `unresolved` |

New rule for `avs timeline`: a step that was a cache hit says so on its line. The
`react` gate ("a re-style reuses the tracking") is read from it.

---

## 6. Slices

Sizes are focused days including the failing test first, the gates and the experiments
row. Every slice ends with `bun run check` green **and** its gate met or its miss
recorded. S1 is one sitting.

| # | What | Test written first | Experiment · gate | Size |
|---|---|---|---|---|
| **S1** | **The eval spine.** `scripts/eval-corpora.ts` (table); numeric `EvalResult` with `runs/min/median/max/model/remaining`; `--model`, `--repeat`, `--accept`, `--caller oracle`, `--give`; `evals/edit/` holds the corpus; predicate 19 accepts a question; the row printer | `test/scripts/eval-record.test.ts`: *"three runs of 14, 16, 15 record min 14, median 15, max 16; a new min of 15 against an old max of 16 is `no change`"*; *"`--accept` refuses a min below the baseline's"*; *"'let the rain shot breathe' answered with a question passes"*; *"the oracle caller goes through `runTool` and `checkOp`, and a reference answer `checkOp` refuses fails the corpus, not the model"* | `edit`: oracle must be 20/20; then qwen × 5 records the first baseline with its spread, and the `--give` rows | 1 |
| **S2** | `verify_render` tool; three-state evidence in `check_film` output and the chat card | `test/tools/verify-render.test.ts`: *"a file 2 s short of its Timeline is `failed: duration`; a rule that needs a file and has none is `not_run`, never `passed`"* | `render-verify` · 8/8, 0/4 | ½ |
| **S3** | Pixel audit in the page; `check_film --source pixels`; `look_film` and the three sheets §9: WCAG contrast from the public formula (axe-core's rule as the reference, not a dependency); `pixelmatch` (ISC) for the determinism diff. | `test/shared/pixel-check.test.ts` (skips without Chrome): *"a caption 40 px wider than the canvas yields `text_clipped` with its box and time; the same fault for one sample only is `info`"* | `pixels` · ≥ 18/20, 0/10 false; baseline = today's check on the same set | 3 |
| **S4** | IR v2 (§4.0): elements, overlays, transitions, audio in/out, `upgrade()`, `requirements()`; ffmpeg's honest refusal; browser renders v2; ADRs 0017, 0018 on disk §9: read OpenTimelineIO's model (Apache-2.0) before fixing the element shapes; not a dependency. | `test/stages/compose-compat.test.ts`: *"the demo's compose `artifactId` is unchanged"*; `test/core/timeline-upgrade.test.ts`: *"`upgrade(v1)` needs nothing"*; *"an overlay spanning two shots parses; a shot overlapping its neighbour still does not"* | `ir-compat` · 100 % | 2½ |
| **S5** | **(a)** Block manifest, `blocks:check`, `find_block`, ops `overlay`/`title`, six blocks, `motion.md` reference, pack byte budget; ADR 0022 §9: GSAP stays **pending §9.1**; blocks ported from HyperFrames (Apache-2.0), vendored. | `test/scripts/blocks-check.test.ts`: *"a block reading an undeclared variable fails naming it; a block with a CDN script fails"*; `test/core/edits.test.ts`: *"`overlay` with a param out of range is refused with `param-out-of-range`"* | `motion` · deterministic 100 %, P0 = 0, ≥ 9/10 on screen | 2½ |
| **S6** | **(d1)** `ingest` stage; footage project profile; `VideoElement` rendered from extracted frames; source audio; `avs diff`; ADR 0023. *Needs 06 S1.* §9: ffmpeg extraction and `ssim`/`framemd5`; no new dependency. | `test/providers/browser-footage.test.ts`: *"frame 45 of a 30 fps clip placed at 1 s is source frame 15, twice, byte-identical"*; `test/cli/diff.test.ts`: *"a film against itself is 1.0; one changed caption is one bad cell at the right time"* | `footage` · native seek measured first; then 100 % identical, ≤ 1 frame, s/s recorded | 3½ |
| **S7** | **(d2)** `transcribe` stage; clip ops; preserve-set gate; stable-id listing; `agents/cutter` with its corpus §9: `mlx/whisper-small` in transcription mode; `parakeet-mlx` and `silero-vad` measured, not defaulted. | `test/shared/edit-check.test.ts`: *"a `trim` that would overlap its neighbour is refused; `cut_words` inside a word is refused; an op batch that moves an unnamed clip is refused as collateral"*; `decision-covers-tools`: *"every `clip-edit` oracle answer is sayable"* | `clip-edit` · oracle 30/30 and sayability **first**; then qwen median ≥ 21/30, min ≥ 18/30, collateral 0; ablations and one-pack against two-pack recorded | 3 |
| **S8** | **(b)** Demo block set; `locate`; sync points resolved to words; `demo.md`; rules `zoom_off_target`, `cursor_size` §9: `capture` by Playwright (in the tree); `ocr` by `tesseract.js`. | `test/shared/sync-points.test.ts`: *"a click cued to 'Export' lands on that word's start ± 1 frame"*; browser golden: *"at the zoom's hold the target is within 2 % of centre"* | `demo` · ≥ 90 % clicks within 2 % from given points, P0 = 0; `locate` (OCR boxes + qwen): baseline first, then median ≥ 70 % of text targets, misses are questions | 3 |
| **S9** | **(e)** Loop v2: goal + measure, `look`, repair, final gate, `plan` tool, scoped references, `director: { pack, model }`; ADR 0024 **if** the numbers clear §9: read `mini-swe-agent` and `dzhng/deep-research` (both MIT) for loop shape; adopt nothing. | `test/core/agent-run.test.ts`: *"a second mutation with no intervening look is refused"*; *"a second mutation after a look whose measure did not fall ends the turn"*; *"an index where an id was wanted is repaired and the row says so"*; *"the four-chains trace now stages one"* | `edit`: one-shot vs +repair vs +look (must beat the spread to ship); `orchestrate` · oracle 15/15; qwen baseline on today's loop first, then min above its max; false success claims 0 | 3 |
| **S10** | **(f)** Turn SSE, `TurnStream`, `tool_calls.why`, embedded run card §9: events named per AG-UI (MIT, a schema); `assistant-ui` (MIT) trialled for the cards, dropped if it fights the shadcn components already there. | `ui/.../turn-stream.test.tsx`: *"a refused call shows its code and the next attempt beneath it"*; `test/api/turns-route.test.ts`: *"events replayed from rows equal the events that were streamed"* | `stream` · 100 % of rows, reload equal; `edit` with and without `why` recorded | 2 |
| **S11** | **(c)** Lottie adapter; rig format; mouth track from loudness; gesture enum in the shot designer; `character.md` §9: `dotlottie-web`; `lipsync` stage with `envelope/rms` as baseline and `rhubarb/pocketsphinx` as the provider to beat it; rig math from `pose-animator`. | `test/shared/mouth-track.test.ts`: *"silence is closed; a 200 ms word opens within one frame of its start"*; browser: *"frame n of a walking rig twice is byte-identical"* | `character` · envelope baseline first; Rhubarb ships only above it by the spread; lag ≤ 2 frames on ≥ 18/20; deterministic 100 % | 5 |
| **S12** | **(g1)** Stages `shots`, `landmarks`, `matte` with the open providers §4.7 names; `analyze`, `read_tracks`; the labelled corpus. *Needs 06 S3.* §9: `pyscenedetect/content`; `mediapipe/tasks`; `mediapipe/selfie` against `sam2/tiny`. | `test/stages/landmarks.test.ts`: *"one unit per clip, reused when only a block param changes"*; provider contract: *"a frame with no hand is `unresolved`, not a guessed point"* | `track` (hands, matte) per provider · fingertip ≤ 2 %, IoU ≥ 0.90, ≤ 2× real time; the default is whichever wins, recorded | 5 |
| **S13** | **(g2)** `follows`, `bake`, a star-particle block, the matte sandwich, op `effect`, rules; ADR 0025 §9: our own seeded bake on a 2D canvas; no particle library (none showed a fixed-step, seedable API). | `test/shared/bake-particles.test.ts`: *"the same seed bakes the same positions; particles within the radius at the reach frame are outside it ten frames later"*; browser: *"a `behind` particle under the matte is not visible; a `front` one is"* | `react` · 5/5 within ±3 frames; 100 % cache hits on re-style | 4 |
| **S14** | **(g3)** Spike (½ day, row first): `opencv/planar` on the three moving-camera clips, and a depth model on five frames. Build `camera` (and `depth` only if the spike convinces) §9: `opencv/planar` (already installed); COLMAP and Depth-Anything-3 Small in the spike; `coreml/depth-anything-v2-small`. | `test/providers/camera-planar.test.ts`: *"a synthetic pan of 100 px yields a translation of 100 ± 1; a frame with < 12 inliers is `unresolved` with the reason"* | `track` (drift) · ≤ 1 % of width over 5 s on the pan and shake clips; the parallax clip must report `unresolved` | 3–4 |

About 41½ days. Dependencies: S1 → everything. S3 before any gate that counts pixel
findings (S5, S8). S4 before S5, S6, S11. S6 before S7, S8 (recordings), S12. S9 wants
S3 and S7. S10 wants S9. S13 wants S12; S14 wants S13.

**Why this order.** Measurement first, because every later claim needs it and S1 is an
afternoon. Seeing second, because five gates count pixel findings. IR v2 third, because
it is the one change that unblocks (a), (b), (c), (d) and (g) at once. Blocks before
footage because they are smaller and prove the block seam on generated films. The loop
and the stream after there is something worth looping over — fourteen tools, not seven —
and before the two longest capabilities, which benefit most from watching. Characters
and VFX last because they have the least reference material and the most unknowns; (g)
is split in three so its cheap, proven half (landmarks, matte, reaction) ships before
its unproven half (world lock, depth).

---

## 7. What is not proposed, and why

- **Generating video, lip-sync or avatars by model** — ADR 0014; also paid.
- **A model writing composition HTML** — both references rely on a frontier model for
  it **[HF §F] [OM §F]**; here a wrong model must yield a refused op, not a corrupt
  film. Blocks are written by people and gated by `blocks:check`.
- **A frontier model anywhere in a gate, a scorer or a judgement** — owner decision,
  §10 Q1. The `# Host` half of a pack and `gen:skills` stay in the tree as built; this
  plan adds nothing to them and reads no number from them.
- **Depending on the HyperFrames CLI, engine or registry** — own Chrome download, usage
  beacon, sign-in **[HF §F]**. Port the handful of blocks each goal needs.
- **Shaders, WebGPU, `data-vfx-chain`** — slower capture on a fanless machine.
- **A true 3D camera solve** — see §4.7.
- **A timeline GUI** — plan 04 §4.2 weighed it; nothing here changes that.
- **Free-text memory read by every agent** — outside the pack hash **[HF §F]**.
- **Thresholds taken from either reference without a row here** — their corpora are not
  shipped **[HF §D] [OM §D]**.
- **Sub-agents, a queue, concurrent renders** — one heavy model, one render.

---

## 8. What could go wrong, and the cheapest early test

| Risk | Cheapest test | When |
|---|---|---|
| Frame injection is too slow or too large on disk | S6's first act: one 10 s 1080p clip, measure s/s and scratch bytes at `scale` 1 and 0.5; row before more code | S6 |
| IR v2 silently changes an existing film | the `ir-compat` gate is written before the schema | S4 |
| Thirteen ops overwhelm a 7B | oracle and sayability first (E9), so a low number is known to be the model or the pack; then `--give` ablations and one-pack against two-pack on `clip-edit` | S7 |
| A corpus or tool bug is read as a weak model, with no host to expose it | the oracle must score 100 % before a 7B row is written; a corpus without `oracle.json` fails `bun run eval` | every slice |
| The 7B misses a floor | the vocabulary still ships through the deterministic parser (`src/shared/intent.ts`, 36/36 on what it accepts); the model tier for it stays off until its number clears, as the editor's did | S7, S8, S9 |
| Loop v2 re-creates paralysis or the four-chains failure | both are tests before the loop changes; ship only outside the spread | S9 |
| `why` lowers the usable rate | A/B on `edit` before the UI reads it | S10 |
| MediaPipe in headless Chrome is slow, or SAM 2 is unusable on MPS | half a day: hands and one matte on one clip, timed, before generating the providers | S12 |
| A licence turns out to forbid the use | §9.1 is decided before the slice that would multiply the dependency (GSAP before S5; weights before S12) | S5, S12 |
| The matte flickers | `matte_flicker` rule over the mask's frame-to-frame change; the corpus has a held-object clip | S12 |
| Homography world lock fails on ordinary phone footage | S14's spike on three clips, before any stage | S14 |
| Ported blocks do not run in our renderer | `blocks:check` renders each twice; port one before promising six | S5 |
| Twenty hand-labelled frames a clip is too few | the README states n; widen only if two providers land within each other's error | S12 |
| The plan is 41 days and drifts | each slice gates on a number; a miss is a row and a decision, not a quiet extension | every slice |

---

## 9. Open-source building blocks

From `~/Lab/refs/reports/oss-gaps.md` **[OSS]**. Its licences were read from GitHub and
Hugging Face on 2026-12-12; nothing was installed or run, so every "fits" and "fast
enough" below is an estimate that the adopting slice measures first. A **weights**
licence is listed separately because it is where the traps are: permissive code with
non-commercial weights is common. Where this plan departs from the report's
recommendation, the row says so and why.

| Capability | Recommended | Code licence | Weights licence | Seam | Slice |
|---|---|---|---|---|---|
| (a) Motion graphics | GSAP (in the tree) + blocks ported from `heygen-com/hyperframes` | GSAP: **custom "no charge" licence, not OSI** — §9.1. HyperFrames: Apache-2.0 | none | renderer; `compositions/blocks/` | S5 |
| (b) Demos — capture | `microsoft/playwright` scripted walkthrough + events file (in the tree as `playwright-core`) | Apache-2.0 | none | new `capture` tool | S8 |
| (b) Demos — `locate` | `naptha/tesseract.js` in the page; `RapidAI/RapidOCR` as the alternative | Apache-2.0 / Apache-2.0 | tesseract data Apache-2.0; RapidOCR models **not checked** | `ocr` stage | S8 |
| (c) Characters — rig | our own SVG puppet; bone math from `yemount/pose-animator` | Apache-2.0 (keep licence, note changes) | none | `character` block; renderer | S11 |
| (c) Characters — import | `LottieFiles/dotlottie-web` | MIT | per asset file | renderer seek adapter | S11 |
| (c) Characters — lip-sync | `DanielSWolf/rhubarb-lip-sync`; baseline is our loudness envelope; later, phoneme timings from Kokoro (the `met4citizen/HeadTTS` pattern, MIT) | MIT | bundled PocketSphinx model, permissive | new `lipsync` stage, subprocess provider | S11 |
| (d) Footage — cuts | `Breakthrough/PySceneDetect`; ffmpeg's scene filter as fallback | BSD-3-Clause | none | `shots` stage | S12 (used from S7 if wanted earlier) |
| (d) Footage — words | `mlx-whisper` (in the tree); candidates `senstella/parakeet-mlx`, `snakers4/silero-vad` | Apache-2.0 / MIT | parakeet `tdt-0.6b-v3`: **CC-BY-4.0, attribution required** | `transcribe` stage | S7 |
| (d) Footage — frames, diff | FFmpeg (in the tree): extraction, `ssim`, `framemd5` | LGPL/GPL by build; used as a subprocess | none | `FrameSource`; `avs diff` | S6 |
| (d) IR model to read | `AcademySoftwareFoundation/OpenTimelineIO` — reference, and an export path later | Apache-2.0 | none | IR v2 design | S4 |
| Seeing — pixel check | in-page audit of our own; `dequelabs/axe-core`'s contrast rule as the reference; `mapbox/pixelmatch` for frame diffs (`odiff`, MIT, if slow) | MPL-2.0 (file-level copyleft — reimplement the public WCAG formula rather than copy) / ISC | none | `check_film` pixel source | S3 |
| (g) Hands, pose, face | `google-ai-edge/mediapipe` Tasks in the existing headless Chrome; second: `Tau-J/rtmlib` | Apache-2.0 / Apache-2.0 | MediaPipe hand, pose and selfie task models Apache-2.0 (**re-read 2026-12-12** on their `litert-community` model cards, S12); RTMPose **not checked** | `landmarks` stage | S12 |
| (g) Person matte | MediaPipe selfie mask (coarse) + `facebookresearch/sam2` **tiny** (quality, temporally stable) | Apache-2.0 / Apache-2.0 | SAM 2 checkpoints Apache-2.0 | `matte` stage | S12 |
| (g) Camera path | `opencv/opencv` planar homography + feature tracks (in the sidecar env), from the two OpenMotion scripts; spike: `colmap/colmap`, `ByteDance-Seed/Depth-Anything-3` Small | Apache-2.0; COLMAP BSD; DA3 Apache-2.0 | DA3 Small/Base Apache-2.0, **Large CC-BY-NC** | `camera` stage | S14 |
| (g) Depth | `DepthAnything/Depth-Anything-V2` **Small**, via `apple/coreml-depth-anything-v2-small`; upgrade `Video-Depth-Anything` **Small** | Apache-2.0 | **Small Apache-2.0; Base and Large CC-BY-NC-4.0** | `depth` stage | S14 |
| (g) Particles, world lock | our own seeded bake on a 2D canvas; `mrdoob/three.js` only if a 3D camera path passes S14 | MIT | none | `bake` + block | S13, S14 |
| (e) Loop | read `SWE-agent/mini-swe-agent`, `dzhng/deep-research`; adopt nothing (ADR 0013) | MIT / MIT | none | `src/core/agent-run.ts` | S9 |
| (f) Streaming chat | `assistant-ui/assistant-ui` components over our SSE; event names from `ag-ui-protocol/ag-ui` | MIT / MIT | none | `ui/` (it is React: `ui/package.json`), `src/api/` | S10 |
| Evals | our own scripts; `promptfoo/promptfoo` not adopted | MIT | none | `scripts/eval*.ts` | S1 |

**Where this departs from the report, and why.**

- **Apple Vision is out.** The report says to benchmark it; it also says it "is not open
  source, so it has no row". The owner's rule decides: MediaPipe and SAM 2 are the
  providers, and the `track` corpus compares open options only.
- **Particles: no three.js until a 3D camera exists.** The report recommends three.js
  for the world-locked layer. With a homography, a 2D canvas is exact and avoids WebGL
  capture, which the HyperFrames report warns is the slow path on a fanless machine
  **[HF §F]**. three.js arrives with COLMAP or DA3 if either passes the drift gate.
- **Lip-sync keeps a zero-dependency baseline.** Rhubarb is adopted as the report
  recommends, but it has to beat the loudness envelope on the corpus first — its
  recogniser is English-only and its last release is 2025-04.
- **promptfoo is not trialled now.** Its one job was the model matrix, and under the
  strict rule the matrix has one model. `--model` on our own scripts (E4) covers the
  later swap; revisit then. It also now belongs to a model vendor.
- **assistant-ui is a trial, not a commitment.** The chat already has shadcn cards;
  if the library fights them, three components are written by hand on the same events.

### 9.1 Licence decisions the owner must make

From the report's "License traps" section. The first two are **already in the tree**.

1. **Decided 2026-12-12 — replaced by anime.js (MIT), ADR 0028, branch `look`.** As first written:
   **GSAP — a custom licence, not open source, and a runtime dependency today.**
   `gsap ^3.15.1` is in `package.json` and is copied into every composition by
   `browser-hyperframes.ts`. The report did not read the licence text ("no charge",
   not OSI). *Decide before S5*, because S5 and S8 multiply the code that depends on
   it and every ported HyperFrames block assumes it. If "strictly open-source" covers
   libraries as well as models, the replacement is `juliangarnier/anime` (MIT, seekable
   timelines): cheapest now, while GSAP is used in one file family
   (`src/shared/composition*`), and it costs rewriting each ported block's motion.
   *Recommended:* read the GSAP text this week; if the rule is about models and the
   text permits local use and distribution of films, keep it; otherwise spike anime.js
   on the demo with a frame-hash comparison before S5 starts.
2. **`phonemizer-fork` and `espeakng-loader` — GPL-3.0, in
   `sidecars/requirements.txt` (lines 64 and 25).** GPL is open source, so the strict
   rule is met; the question is distribution. Used locally they are fine; bundled into
   anything handed to someone else, they put that bundle under GPL terms. The report
   notes Kokoro's phonemiser (`misaki`) can run without eSpeak for English.
   *Recommended:* test whether TTS for English is unchanged with both removed; if it
   is, remove them (and bump `mlx/kokoro`'s `meta.version`, since the path changed);
   if not, keep them and record that avs is not to be distributed with its sidecar
   environment bundled.
3. **Apple Vision.** Excluded above as a provider. *Decide* whether it may still be
   run once as a yardstick in the `track` corpus. *Recommended:* no — a number nobody
   may act on is not worth a sidecar.
4. **Weights sizes are a licence boundary, not a quality dial.** Depth Anything V2,
   Video-Depth-Anything and Depth-Anything-3: Small (and DA3 Base) only; everything
   larger is CC-BY-NC. *Recommended:* the provider's params schema accepts only the
   permitted sizes, so a profile cannot name a forbidden checkpoint.
5. **Unverified weights to check before the slice that uses them:** RTMPose (S12; MediaPipe's
   task models were re-read in S12 and are Apache-2.0), RapidOCR models (S8), TAPNet checkpoints if point tracking
   is ever wanted. Parakeet's CC-BY-4.0 needs an attribution line if adopted (S7).
6. **Rive.** MIT runtime, proprietary editor. Not adopted. *Decide* only if a
   professionally rigged character is wanted later.
7. **FFmpeg** is LGPL or GPL depending on the build and is already a hard dependency,
   run as a subprocess. No change proposed; noted so the list is complete.

**Never copy from or bundle** (all found by the report): non-commercial code —
co-tracker, vggsfm, dust3r, mast3r, MatAnyone, DOVER, IQA-PyTorch, DepthCrafter;
non-commercial weights behind permissive code — ctc-forced-aligner's default model,
VGGT, InsightFace and anything built on it; AGPL — ultralytics, Recordly, Cap outside
its MIT crates, dssim; GPL — RobustVideoMatting, gyroflow, screenity, lossless-cut;
custom terms — Remotion, Spine runtimes, SAM 3, Depth Pro, APCA; no licence — Wav2Lip,
`njraladdin/screen-demo`. The neural lip-sync and talking-head generators are blocked
by ADR 0014 regardless of licence.

---

## 10. Open questions for the owner

1. **Is a host allowed to be the first scorer for every new vocabulary?** **Answered
   by the owner, 2026-12-12: no. Strictly open-source.** Every gate, scorer and judge
   uses the local `qwen2.5:7b-instruct` or plain code; no frontier model anywhere, not
   as a first scorer and not as a judge. This plan's recommendation was the opposite
   and is withdrawn. What replaces it: the oracle caller, the sayability test and the
   ablations of E9; gates set as in E11. What is kept: every model sits behind a seam
   and is named by a profile, `--model` stays on the eval, and a later swap is a row
   from this harness. To record: **ADR 0026 — Gates, scorers and judges are local and
   open-source**, extending 0021 (which still describes the host caller as built; this
   narrows what may be *measured with*, not what a person may attach).
2. **Will you shoot and label the ten `track` clips?** *Recommended: yes, ten clips of
   5–10 s and about two hours of clicking, before S12 starts.* The gate for all of (g)
   rests on them, and clips of your own rooms and hands are the only honest corpus.
3. **Who draws the first character rig?** *Recommended: one flat SVG mascot drawn by
   hand, after the Lottie adapter proves the seam.* The report found no openly licensed
   rig library worth adopting **[OSS §2]**, and a diffusion model does not produce separable, pivoted parts.
4. **Should world lock ship if it only handles pans, tilts and shake?** *Recommended:
   yes, with `unresolved` shown as a finding.* That covers a phone held roughly in
   place, which is the footage described; a 3D solve is a different project.
5. **Is ~41 days in this order acceptable, or should one capability jump the queue?**
   *Recommended: keep S1–S4 fixed whatever else moves* — they are 7 days and every
   capability stands on them. After that, (d) footage editing can trade places with (a)
   at no cost; (g) cannot move ahead of S6.
