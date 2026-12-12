# 0029 Image-to-video settings: sd.cpp + Wan2.2-TI2V-5B Q4 + tiny decoder + fewer steps, CFG schedule, step cache — amends 0027

Status: accepted (owner approved 2026-12-12 after the measured runs below; clip length and estimate revised the same day after run #7). Amends ADR 0027 and its 2026-12-12 amendment: the settings, and how a clip fills its shot. Nothing else in 0027 changes (animate levels, per-shot marks, the `[sdcpp/wan2.2-ti2v-5b-q4, none]` chain). A new ADR rather than a second amendment, because this replaces 0027's settings with measured ones.

## Context

ADR 0027 (amended) chose Wan2.2-TI2V-5B as Q4_K_M GGUF through stable-diffusion.cpp, at the model's own 720p size, 121 frames, the full Wan2.2 VAE and sd-cli's default steps. Measured on the owner's 32 GB M4, that cost more than 9 min a step at 704x1280x121f (about 3 h a clip), and even at 480x832x49f with 20 steps: 57 s to encode the still, 1770 s sampling, and a full-VAE decode still running after 35 min. Most of the time went to the full VAE (3D convolutions on Metal) and to 20 steps at two passes each (CFG 6).

## Decision

`sdcpp/wan2.2-ti2v-5b-q4` 2.0.0 runs, per animated shot:

```
sd-cli -M vid_gen --diffusion-model Wan2.2-TI2V-5B-Q4_K_M.gguf --tae taew2_2.safetensors
  --t5xxl umt5-xxl-encoder-Q4_K_M.gguf -i <still> -p <prompt> -n <Wan's own negative>
  --sampling-method euler --steps 10 --flow-shift 3 --cfg-scale 6
  --extra-sample-args "guidance_schedule=6x4+1x6"   # CFG 6 for steps 1-4, then 1: one pass
  --cache-mode easycache                            # DiT step cache, default threshold 0.2
  --flash-attn auto
  -W 480 -H 832 (9:16) | -W 832 -H 480 (16:9) | 640x640 (square, unmeasured)
  --video-frames 49 --fps 24 --seed <run seed + beat index>
```

- **Tiny decoder.** `taew2_2` (madebyollin/taehv) encodes the still and decodes the clip in seconds; the full `Wan2.2_VAE.safetensors` is not read at runtime. The file stays in the weights folder for now (nothing else reads it; delete it when the owner says).
- **480p, 49 frames (~2 s) by default, at most 73 (~3 s), however long the shot** (run #7: 97 frames cost 2.7x and broke the picture). ffmpeg plays the clip forward then back (trimmed to a shorter shot), so it ends on the still it began on; it is never held or stretched. Compose plays it at speed over the still, held while it plays, and the still then makes its camera move for the rest of the shot (an overlong beat's moves fold into that one shot, as before). This replaces 0027's fill to the whole shot. Compose scales it to the canvas.
- **Every setting is a zod param** with these defaults (`steps`, `cfgScale`, `flowShift`, `guidanceSchedule`, `cacheMode`, `flashAttn`, `frames`, `fps`, `extraArgs`).
- **Prompt rule — gentle motion only** (`shared/animate.ts` `motionPrompt`): describe what is in the picture, then the same generic suffix, "Everything in the picture stays in place. Slow, steady camera push-in. Same scene throughout, no new objects." Never ask for an event that changes the scene ("lifts off", leaving the frame, a scene change): even the faithful setup invents it (run #7). Big actions come from separate images and cuts, not from the clip. No topic words in code. A generated still is described by its image prompt. A supplied still has none yet, so its narration stands in; a vision-caption step goes there later (`TODO(vision-caption)` in `stages/video/stage.ts`; qwen2.5-vl 7B, licence check pending, not in this change).
- **Defaults unchanged:** animate level `hero` (the opening shot), `all` and per-shot marks as in 0027.
- **Install:** `scripts/build-sdcpp.sh` (release `master-1233-571e42f` zip, sha256 cd2447cb…21df, or a local zip) and `scripts/fetch-wan-gguf.sh` (each weight pinned by revision and sha256, or copied from a local folder). `avs doctor` names every missing binary or file.

## Measured evidence

Same still (rocket on its pad, `run_mxkhw9gg` image-0000), 480x832, 49 frames = 2.04 s unless noted, sd.cpp release `master-1233-571e42f`, M4 32 GB. Scripts, logs, frame strips and clips are in `~/Lab/refs/evidence/i2v-2026-12-12/` (README.md has the table). The repo copy is `evals/i2v/` (README, the chosen run's strip and compare PNGs). Rows 9-15 in docs/experiments.md hold the same runs.

| # | Setup | encode | sampling | decode | total | faithful? |
|---|---|---|---|---|---|---|
| 1 | Wan 5B Q4, full VAE, 20 steps euler, CFG 6, flash auto | 57 s | 1770 s (76-108 s/step) | > 35 min, killed | > 65 min | not seen |
| 1b | same, 704x1280x121f | 98.8 s | > 9 min/step | - | ~3 h est., stopped | - |
| 2 | FastWan2.2 q6_k + tae, 3 steps lcm, `--flash-attn off,diffusion=on` | 2.3 s | 224 s/step | - | stopped | - |
| 3 | FastWan2.2 q6_k + tae, 3 steps lcm, flash auto | 0.75 s | 170 s | 7.75 s | 192 s | **no**: the scene jumps after frame 0, a second rocket appears |
| 4 | #3 with a motion-only prompt | 0.3 s | 144 s | 5.75 s | 161 s | **no**: same drift |
| 5 | FastWan + full VAE per the official template (VAE flash off, tiling 256), 9 frames | 73 s | 32 s | > 4 min for 9 frames, stopped | - | - |
| **6** | **Wan 5B Q4 + tae, 10 steps, CFG 6x4+1x6, easycache (skipped 4/10), flash auto** | **2.2 s** | **415 s** | **6.2 s** | **442 s** | **yes**: same rocket, tower and framing, smoke and flames move |
| 7 | #6 at 4 s (97 frames), prompt asks for liftoff | 0.35 s | 1182 s (3/10 cached; CFG steps 217-271 s, single 102-122 s) | 13.3 s | 1212 s, peak 5.1 GB | **no**: the launch is done by an invented second rocket; the original ghosts into the smoke; a dark smudge after the midpoint |

The chosen run peaked at 5.0 GB footprint (`/usr/bin/time -l`) and #7 at 5.1 GB, so `meta.ramGB` is 6. Time is not linear in length: 97 frames took 2.7x the time of 49, because attention spans every frame. `clipSeconds(frames)` in `shared/animate.ts` joins the measured points (49 frames 442 s, 97 frames 1212 s) with straight lines and never goes below 442 s. `MINUTES_PER_SHOT` is ceil(clipSeconds(49) / 60) = 8. That is what the chat says for `hero`, marked "estimate" until more runs.

## Rejected alternatives

- **The original MLX Wan2.2-TI2V-5B release (34 GB, then a 4-bit convert):** too large for a 32 GB machine's disk and RAM budget, ~3 h to download. The owner chose GGUF (0027's amendment).
- **FastWan2.2-TI2V-5B (Apache-2.0, 3-step DMD):** fast but not faithful (#3, #4). sd.cpp's docs/models/wan.md says its I2V preset is an extension: "the examined FastVideo DMD pipeline does not consume an input image, so it does not establish reference parity for this task". The measured drift agrees. The Perflow DMD 4-step LoRA (trained on T2V) carries the same risk and was not tried.
- **Wan2.2-TI2V-5B-Turbo (quanhaol):** CC BY-NC-SA 4.0, non-commercial. Its apache-2.0-tagged GGUF re-uploads cannot relicense it (0027).
- **lightx2v 4-step distills:** A14B only, too heavy. `inference-sh/Wan2.2-TI2V-5B-LightX2V-Diffusers` holds no weights.
- **The full Wan2.2 VAE on Metal:** 57-73 s to encode, decodes of tens of minutes (#1, #5). Research is in `~/Lab/refs/evidence/i2v-2026-12-12/i2v-alternatives.md`. The tiny decoder trades a little softness for about 300x the speed.
- **Full size, 704x1280x121f:** more than 9 min a step (#1b).
- **`--flash-attn off,diffusion=on`:** the docs' example for small-VRAM GPUs; 4x slower on this Mac (#2).
- **Clips longer than ~3 s, and prompts that ask for events (limits, #7):** 97 frames took 1212 s against 442 s for 49, and a liftoff prompt made the faithful model invent a second rocket and ghost the first. Wan here is for gentle motion in 2-3 s clips.

## Consequences

- Clips look a little softer (tiny decoder, 480p scaled up).
- About 7.4 min per 2 s clip on this M4, so `hero` (one clip) stays the default and `all` costs about 8 min a shot.
- A long shot moves for its first ~4 s (the clip, forward and back), then carries on as a still with a camera move.
- The full VAE is not used.
- The FastWan files the integrator downloaded (`models/fastwan2.2-ti2v-5b-gguf/FastWan2.2-TI2V-5B-q6_k.gguf`) are unused. They are not deleted until the owner says so.
- The old pending rows 6-8 in docs/experiments.md are superseded by rows 9-15. Row 8 (hero vs all on a film) is still to run with these settings.

## Licences (commercial use allowed, read 2026-12-12)

| Component | Licence | Pinned at |
|---|---|---|
| stable-diffusion.cpp `sd-cli` | MIT | release `master-1233-571e42f` = commit 571e42fb77 |
| ggml | MIT | bundled in the release |
| libwebm, libwebp | BSD-3 | bundled in the release |
| BoringSSL | Apache-2.0 / ISC | bundled in the release |
| `QuantStack/Wan2.2-TI2V-5B-GGUF` Q4_K_M | Apache-2.0 | 57437632dd, sha256 95b19697…55e2 |
| `city96/umt5-xxl-encoder-gguf` Q4_K_M | Apache-2.0 | b535255bee, sha256 17cf97a5…4a40 |
| `madebyollin/taehv` `safetensors/taew2_2.safetensors` | MIT | 9055eee039, 22,848,048 B, sha256 b84609b2…5325 |
