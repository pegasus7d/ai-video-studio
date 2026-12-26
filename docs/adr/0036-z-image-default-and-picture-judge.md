# 0036 Z-Image Turbo draws the stills, and a local vision model looks at each one

Status: accepted (owner approved 2026-12-26: Z-Image Turbo as the default stills model if it is not worse in an A/B, and a local picture judge). Supersedes nothing; `mlx/flux2-klein` stays a routable provider.

Decision: `mlx/z-image-turbo` is the default for generated stills in every profile that generated with FLUX.2 klein. `ollama/qwen3-vl` (Qwen3-VL 8B) looks at each generated still inside the image stage; one with a problem is drawn again at most twice, and the best try is kept with a warning. A `judge` stage records the same verdict for each clip's first and last frame and changes nothing.

## Z-Image Turbo

- **Licence:** Apache-2.0, on both the original card (`Tongyi-MAI/Z-Image-Turbo`) and the 4-bit weights used (`mflux-community/z-image-turbo-mflux-q4`, 5.9 GB).
- **Settings are the card's:** 9 steps, guidance 0. No negative prompt exists at guidance 0, so "no X" and "without X" are cut from the prompt. Sizes are the authors' own (720x1280, 864x1536 and their landscape twins).
- **A/B, 10 prompts, same seeds, 720x1280, M4 32 GB** (`image-ab.ts` (script removed 2026-12-26, see git history); numbers in `docs/experiments.md`, contact sheets in `~/Lab/refs/evidence/image-ab-2026-12-26/`):

| | FLUX.2 klein, 4 steps | Z-Image, 9 steps | Z-Image, 5 steps (4 prompts) |
|---|---|---|---|
| Seconds a still | 75 | 241 | 145 |
| Peak GB (MLX) | 5.33 | 6.66 | 6.64 |
| Flagged by the judge | 0 of 10 | 1 of 10 | 1 of 4 (the same prompt) |

- **Why it is the default although it is slower and the judge gave it no win:** the owner's test was "not worse". Seen side by side by the builder, it is not: ants, elephant, hands and the watering can are more natural, and the crane scene has more plausible workers. The one flag is an eagle that looks older than the chick asked for; FLUX drew that prompt better. This is one person's reading of ten pairs, not a blind test.
- **Steps:** `hybrid` (upload quality) uses 9. The other profiles use 5, which looked the same on the four prompts tried and saves about 100 s a still. That is below the card's number, on four pictures; raise `steps` if stills look unfinished.
- **Cost:** a 12-still reel spends about 29 min on stills at 5 steps and 48 at 9, against 15 with FLUX, before any redraw. `generateProvider: mlx/flux2-klein` puts the old speed back.

## The picture judge

- **Asked:** what is seen, what was asked, whether that is there, people, lettering, and (in a look of its own) whether the subject is the one in the first accepted still. **Measured in code, not asked** (ADR 0025): a repeat of the previous still, by thumbnail correlation of 0.9 or more. `problemsOf` decides what is a problem; the model only answers.
- **Rules are generic.** No topic from the eval is in the pack.
- **Loop:** draw a batch, look at it, let the judge's model go, draw the failures again: one model resident at a time (ADR 0004, 0006). Try 2 has a new seed, try 3 a reworded, positive prompt. A judge that fails costs the verdict, never the still. Supplied pictures are never judged.
- **Three things measured on the way:**
  - `qwen3-vl:8b` on Ollama 0.31.1 is the thinking build and ignores `think: false`: it thought until the request timed out. `shared/ollama-look.ts` sends a raw prompt with the think block already closed.
  - With the reference attached to the main question the model described the reference (an elephant, for a close-up of a rope). It now gets a separate look.
  - "Same subject" alone flagged four good stills and no bad one, so it is recorded and counts only beside a wrong subject.
- **Eval** (`bun run eval judge`, 57 labelled pictures from nine past films, 21 bad): it flags 17 of the 21 bad stills (recall 81 %) and 3 of the 36 good ones (precision 85 %), 24.6 s a picture with a reference look on most. People 3 of 3, lettering 6 of 6, repeats 2 of 2; wrong subject is the weak one, 9 of 13. 6.4 GB resident.
- **What the eval does not show:** the wording was tuned on the pictures it is scored on, by the person who labelled them, so expect worse on a new film. It still accepts some look-alike young animals: a yellow farm chick and a white bird pass as the young eagle.
- **Not measured:** whether a redraw fixes a flagged still. No full film has been rendered with the loop yet.

## Consequences

- `src/shared/character/sheet.ts` still draws presenter sheets with FLUX. Deleting its weights breaks `avs character sheet` until that is moved.
- Clip verdicts are records only: loops end where they begin (ADR 0030), so the first and last frame are nearly the same picture.

## Note, 2026-12-26: Z-Image Turbo is removed

Owner-approved, after ADR 0037 made FLUX.2 klein the default. The provider `mlx/z-image-turbo` and its weights are gone and every profile draws with `mlx/flux2-klein`. The picture judge stands. `sidecars/mlx_image.py` can still load Z-Image, because `scripts/experiments/shot-ab/` and `vace-proof/` ask it to; they would download the weights again.
