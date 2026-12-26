# 0040 Clips are retimed by frames, never by seconds

Status: accepted (owner, 2026-12-26). Extends ADR 0023.

Decision: output frame k shows source position k x step, where step = source fps x speed / film fps and never varies. `stepFilter` (`src/shared/footage.ts`) puts both the speed and the frame rate into the extraction, so there is one file per film frame. A whole step (30 in 30, 60 in 30, 2x) takes every step-th frame. Any other step, and any variable-rate clip, is motion-interpolated (`minterpolate` mci, as in `cinemagraph.ts`).

Why: turning a time into a frame with floor or `fps=` steps 1,2,1,2, which is judder. It made the jumper reel stutter.

Consequence:
- 0.5x and 0.25x are interpolated too: holding each frame is a regular cadence, but not a constant step.
- A step so near whole that the clip ends within half a frame of its sound counts as whole (29.97 in 30, up to about 16 s).
- A looping clip that needs interpolation is unrolled first, so its seam is interpolated as well.
- Interpolation is slow: about 27 s of CPU for 3 s of 1080p. Whole steps cost nothing extra.
- mci can smear where one thing passes over another, and its vectors are whole pixels, so motion is right to within 1 px.
