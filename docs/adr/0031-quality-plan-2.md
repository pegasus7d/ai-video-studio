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
