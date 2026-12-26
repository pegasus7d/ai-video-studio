# 0043 MiniMax H3 paints whole shots of an animated series

Status: accepted (owner, 2026-12-27). Supersedes ADR 0039 (the repaint and its joined windows), 0033 (3D animals over a picture) and 0038 (the scanned world): their code is removed, and Blender with it.

Decision: `sdcpp/minimax-h3` makes each shot of an animated film in one pass, picture and sound, from a prompt and the pictures of the series bible. The model is the full MiniMax H3 (`minimax_h3_ref2va_pruned-Q4_K_M`) with its 8-step turbo LoRA, for the small previews (352x608) and for the finals (480x832). It runs on Colab, and on the Mac when Colab has no GPU. `profiles/animated-3d.yaml` is the profile, `formats/animated.yaml` its 24 frames a second.

## Why

- The owner watched the 480x832 clip and called the quality awesome; the repaint of a Blender scene never got there. HyperFlow's smaller H3 stays as `model: flash`, not used by default.
- The prompt-v2 test passed (owner): one jump, and each shot goes on from the last, from the words alone. Blender was kept until that test, for blocking out a shot if words were not enough. So the layout, the depth and the windows that joined VACE's clips have nothing left to do.
- H3 gives sound with the picture, at 24 frames a second. Nothing is interpolated and no separate step makes effects: the clip plays once, its own sound 6 dB down under the voice.

## How

- **The prompt is written by code.** The brain fills in plain fields for the whole film at once (`agents/shot-writer`); `src/shared/h3-prompt.ts` puts them in the six sections and adds what the test taught: the shot says how it ends, its one big action happens exactly once, and it opens with the sentence the shot before ended with.
- **The bible is data**: `series/<id>/series.yaml` and its pictures. Characters are named by the brain and described only by the bible.
- **Previews, a pick, a final.** Two previews a shot, `ollama/qwen3-vl` looks at the first and last frame of each, and the seed with the fewest problems is painted at the final size.
- **The shot is as long as its clip.** H3 paints 17k + 5 frames, so the clip is the first such length that covers the line. Cuts are on the film's frame grid.
- **A film without its clip fails.** The route has no `none`: the still under a painted shot is a picture of an empty room.

## What went with Blender

The `hybrid-3d` profile and its cast animals, the caster agent and its eval, and the experiments built on Blender's scripts (`real-world`, `shot-ab`, `vace-proof`, `tools3d`, and `sharp`, which used their runner). Their results stay in `docs/experiments.md`, their code in git before this. The downloaded models stay on disk. A film made with a 3D animal, or a repaint, still plays, but cannot be redone from its beats.

## Known limits

- **The licence leaves out the USA, the EU, the UK and South Korea**, for running the model and for showing what it made (`sidecars/NOTICE.md`). Where Colab's machine stands and where a film is published both matter. Open: the owner decides before anything is published.
- **The final is not the preview, enlarged.** The same seed at another size gave another take when two were compared (their prompts may have differed too). The pick chooses a seed that did well small; look at the finals.
- The judge sees single frames. It cannot see that somebody jumps twice.
- One 480x832 clip nearly repeats every fourth frame while the camera tracks. The cause is not known.
- A shot is at most 14.4 seconds, and at most two characters and the place.
- The Mac has never run it: about 30 GB of weights, which nothing downloads there by itself.
