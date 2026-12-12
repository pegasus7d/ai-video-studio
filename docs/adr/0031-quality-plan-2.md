# 0031 Image prompts aligned per line, clips checked after generation, loops from frame 5, mix at -14 LUFS — amends 0030

Status: accepted (owner brief 2026-12-13, `~/Lab/refs/research/quality-plan-2.md`, items 1-9; evidence `~/Lab/refs/evidence/volcano-2026-12-13/`, run_mxkuetws). Amends ADR 0030 in how a clip is judged and looped; 0030's one-clip-per-picture, locked-camera prompt and seam crossfade stand.

Decision:
- **Beats**: a reply whose description count differs from the lines is never paired by position; each line is asked on its own, with the whole narration as context. A description that fails `checkImagePrompt` (two pictures in one, a diagram word, an echo of the line, under 4 words) is asked once more with the reason. Still failing: `a single photograph of <topic>`, marked `fallback`, which the motion and video stages never animate. The narration is never an image prompt.
- **Clip check**: after generation, a clip moving over under 5 % of the frame, or drifting over 25 grey levels from its first frame to its last, is declined (a note, the chain's `none` ships without it) and the shot keeps its still and camera move.
- **Loop**: the first 5 frames are dropped before anything else, and the colour match takes the mean and spread of the kept frames (not frame 0, which is the still) to the still's. 49 frames loop as 33, 66 slowed.
- **Audio**: the final mix runs through `loudnorm=I=-14:TP=-1.5:LRA=11` in both renderers; the bed is as long as the film, lead-in and tail included, and its own fade lands at the end.

Why:
- The beats model returned 5 descriptions for 6 lines; positional pairing put every picture one shot late and gave the last shot its own narration as a prompt. FLUX.2 has no negative prompt, so a collage has to be kept out of the prompt, not argued against in it.
- The text gate said "moves" for 6 of 6 pictures; measured moving area was 0.2, 3.7, 31.6, 10.5, 93.2 and 2.4 %, drift 8.9, 12.4, 14.6, 8.4, 38.1, 7.5. The three under 4 % looked still, and are softer than the still (480x832 against 720x1280); the 38.1 was a colour morph repeating every loop. Thresholds come from these six clips only: provisional.
- Frame 0 is the still almost unchanged; 0->1 and 4->5 are the clip's two steps and the brightness ramps from there, so matching frame 0 corrected nothing.
- The film measured -25.8 LUFS integrated and its last 2 s had no sound: a platform turns loud uploads down but not quiet ones up.

Consequence:
- `ollama/qwen-beats` 1.7.0, `sdcpp/wan2.2-ti2v-5b-q4` 2.3.0, `mlx/wan2.2-ti2v-5b` 1.2.0, `ffmpeg/kenburns` 1.7.0, `browser/hyperframes` 2.9.0. Beats with a count mismatch cost one ~2 s call per line.
- loudnorm emits NaN on digital silence; a NaN guard (`aeval`) follows it (+0.7 s on a 20-minute film, measured).
- The clip check saves no generation time: only a check on the picture before generation would (a local vision model; not installed, needs the owner's go-ahead).

## Addendum 2026-12-13 — the clip check recalibrated on 13 clips labelled by eye

Owner brief `~/Lab/refs/briefs/build-clip-check-2.md`: the first check was wrong on 4 of the 6 clips of the next API demo (run_mxkyob4g). It dropped gentle mist, lava and smoke as "0–2 % moved" — a pixel counted only when it varied by 6 grey levels — and kept a lava turning orange -> purple, since a grey drift cannot see colour. Acceptance set: 13 raw 49-frame clips with labels by eye (`~/Lab/refs/evidence/clip-check-set/`); their measures, not the clips, are `test/fixtures/clip-check-set.ts`, and `scripts/clip-check-set.ts <dir>` prints the table.

Decision:
- **Motion**: a pixel moves when its grey level, the frame's mean removed, varies by over **1.5** (standard deviation, 64x64, the kept frames); under 5 % of the frame moving is still. The gentlest keep (v2-clip5, smoke) moves 18 %.
- **Colour drift**: the mean per-pixel change of `r - g` and `b - g` (brightness cancels) between the first, middle and last kept frame, the largest of the three pairs; over **7** is declined, "the colour changed". Keeps measured 0.9–5.4, drops 9.2–14.2.
- **Shape drift** unchanged: grey drift over 25 from frame 0 to the last (keeps up to 15.4; v2-clip3's ash ball turning into a fire column 31.1).

Why: 12 of 13 match. **v1-clip5** (black rock, labelled "nothing moves") is kept, deliberately: its texture shimmers, and on every pixel measure tried — share over a fixed or noise-relative threshold, temporally smoothed signal against residual, net change first-to-last, block concentration, at 64x64 and 96x160 — it measured as much motion as the mist (v2-clip2), smoke (v2-clip5) and lava drips (v1-clip0) labelled keep. A threshold that drops it drops them; a kept shimmering rock costs a picture softer than its still, the error the brief was written against costs the motion. Telling shimmer from mist needs a look at the picture (a vision model), not a pixel threshold. A threshold relative to the clip's own frame-to-frame noise was measured and rejected: it put the mist at 2 %.

Consequence: `sdcpp/wan2.2-ti2v-5b-q4` 2.4.0 (`mlx/wan2.2-ti2v-5b` does not run the check). Still 13 clips, one subject (volcanoes, one rocket): provisional.
