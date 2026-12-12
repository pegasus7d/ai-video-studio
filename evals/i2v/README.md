# Image-to-video experiments — 2026-12-12 (M4, 32 GB)
Same input image (rocket on pad, run_mxkhw9gg image-0000), 480x832, 49 frames = 2.04 s unless noted.
sd.cpp release master-1233-571e42f (Metal). Owner approved #6 as the default.

| # | Setup | encode | sampling | decode | total | faithful to image? | verdict |
|---|---|---|---|---|---|---|---|
| 1 | Wan2.2 5B Q4, full VAE, 20 steps euler cfg 6, flash auto | 57 s | 1770 s | >35 min, killed | >65 min | not seen | too slow |
| 1b | same at 704x1280x121f | - | >9 min/step | - | ~3 h est. | - | stopped |
| 2 | FastWan q6_k + tiny decoder, 3 steps lcm, `--flash-attn off,diffusion=on` | 2.3 s | 224 s/step | - | stopped | - | flag 4x slower |
| 3 | FastWan q6_k + tiny decoder, 3 steps, flash auto | 0.75 s | 170 s | 7.75 s | 192 s | NO: scene jump + 2nd rocket | rejected |
| 4 | #3 with motion-only prompt | 0.3 s | 144 s | 5.75 s | 161 s | NO: same drift | rejected |
| 5 | FastWan + full VAE per official template (vae flash off, tiling 256), 9 frames | 73 s | 32 s | >4 min for 9 frames | stopped | - | full VAE too slow |
| 6 | **Wan2.2 5B Q4 + tiny decoder, 10 steps, cfg 6x4+1x6, easycache, flash auto** | 2.2 s | 415 s (4/10 cached) | 6.2 s | **442 s** | **YES** | **CHOSEN** |

Findings
- Full Wan VAE is the Metal bottleneck (encode ~1 min, decode tens of minutes); tiny `taew2_2` fixes it (seconds), slightly softer.
- FastWan drifts by design: sd.cpp wan.md says its I2V preset has no reference parity (FastVideo DMD never consumed an input image).
- Prompt must describe the image + gentle motion only; asking for events ("lifts off") invents them.
- `--flash-attn off,diffusion=on` (docs example for small GPUs) is 4x slower on this Mac; use `auto`.
- EasyCache (threshold 0.2) skipped 4 of 10 steps (~1.67x).
Folders hold each run's script, log, frame strip and mp4 (#1, #2, #5 have logs only). Research: i2v-alternatives.md.
