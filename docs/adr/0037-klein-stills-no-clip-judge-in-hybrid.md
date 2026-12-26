# 0037 The hybrid profiles draw with FLUX.2 klein, look at stills only, and spend Wan on one shot

Status: accepted (owner-approved speed plan, 2026-12-26, `~/Lab/refs/briefs/build-speed.md`). Supersedes the default-model part of ADR 0036 in `hybrid`, `hybrid-fast` and `hybrid-3d`, and its clip verdicts there. The rest of 0036 stands, and the other profiles still draw with Z-Image Turbo.

Evidence: run_my3xqnbg, a 12-shot `hybrid-3d` reel, took 97.2 min: stills 75.2 (13 redraws), clip judge 14.8, everything else 7.2.
After the change the same film took 44.5 min with 1 redraw, at about 102 s a still (run_my4eerln, `docs/experiments.md`).

Decision:
- **Stills: `mlx/flux2-klein`**, 4 steps. `hybrid-fast` and `hybrid-3d` draw at `genScale: 0.67` (720x1280 on a vertical canvas), which is where 75 s a still was measured, against 145 for Z-Image at 5 steps. `hybrid` draws the full canvas, as it did before 0036: about 180 s at 1080p, against 241 for Z-Image at 9 steps and 720x1280. Quality was close in 0036's A/B. `generateProvider: mlx/z-image-turbo` switches back.
- **A plate is judged as a plate.** The still of a cast shot (ADR 0033) is the empty place behind a 3D animal. `ImageIn` and `JudgeIn` carry `plate: true` for it, and then only people, lettering and a repeat of the shot before are problems. It gets no "same subject" look, is never the reference for other shots, and its reworded retry asks for the empty landscape, not for the animal. All 13 redraws above were cast shots flagged for a missing subject.
- **`judge: [none]`** in the three profiles. The clip judge changes nothing in the film (0036), and on that run it flagged all 22 frames it looked at, because it held a clip with an eagle in it to the words of the empty place. `judge: [ollama/qwen3-vl, none]` turns it back on; a cast shot's clip is then judged as a plate too. The stills judge stays on.
- **Motion budget: at most one Wan clip a film**, by the existing level `animate: hero`: the opening shot, about 7.5 min. When the opening is cast it is Blender's and the film has no Wan clip; the level does not move on to the next shot. A cast shot never goes to Wan, even when Blender fails. Every other uncast shot keeps its still and the camera move (Ken Burns).

Consequence:
- The budget is the default, not a lock. `--animate all`, or `animate shot 3` on a finished film, is a person asking for more clips and gets them.
- Depth parallax is not used for uncast shots: the `depth` stage layers supplied pictures only, and its batch eval is still pending (`docs/experiments.md`, `motion` B). Ken Burns is the fallback until that passes.
- A plate that misses its place (asked for a nest, shows a bare cliff) now ships. Redrawing did not fix it: 5 of the 8 flagged plates were still flagged after three tries.

## Note, 2026-12-26: one stills model, and no depth parallax

Owner-approved.

- **Z-Image Turbo is removed.** Every profile draws with FLUX.2 klein, so `generateProvider: mlx/z-image-turbo` no longer switches back.
- **The parallax style is removed**: the profile, the `depth` stage, `python/depth-anything-v2-small`, its sidecar, and `ImageElement.parallax` in the Timeline. Its batch eval never ran and no film used it. MapAnything (`scripts/experiments/tools3d/`) replaces it: it makes a scene the camera can move through, where parallax slid two layers. It is still an experiment, so Ken Burns is the move on a still.
