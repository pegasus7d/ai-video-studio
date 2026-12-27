# 0050 The old local animation styles are removed; H3 is the animator

Status: accepted (owner, 2026-12-27). Ends ADR 0026 (talking presenter) and ADR 0027, 0029 (Wan 2.2 image-to-video), and removes the tools behind ADR 0025's measurements.

Decision: MiniMax H3 (ADR 0043, 0044) makes everything that moves. The local models that used to are gone from disk, and so is their code: Wan 2.2 5B, LivePortrait, MediaPipe (hands, pose, selfie matte), SAM 2.1 tiny. Depth Anything had no code left.

Why: the series is painted by H3 on Colab. A local clip took 7 minutes for 2 seconds that loop, the presenter never passed its eval, and SAM 2 ran at 31-39 times real time.

What follows:

- **A narrated film is stills under a camera move**: `video: [none]`, `animate: off` in `hybrid`, `hybrid-fast`, `fast-animated`, `vertical`, `supplied` and `character`. They cannot route H3 instead: it paints a shot from a series' reference pictures and declines every shot without them.
- **A film made with a removed tool keeps what it made.** A redo reuses that run's own clips when their provider is no longer registered, though its recipe now routes `none` (`toolGone`). A stage a recipe turned off is still off.
- The `presenter` and `track` profiles, the portrait rig with `avs character sheet`, and the `analyze` tool are gone. A film made under one of those two profiles can be watched but not rendered again.
- **The seams stay**: the `landmarks`, `matte` and `camera` stages, the `effect` op and `mock-track`. Nothing real fills the first two, so `effect` works only on made-up or older measurements. Remove them if no measuring tool comes back.
- `comfy/workflow` can still animate a still with a workflow somebody drops in; its default is now `h3-shot.json`.
- `wan2.1-vace-repaint` read its umt5 text encoder from Wan 2.2's folder. To run it, put `umt5-xxl-encoder-Q4_K_M.gguf` in `models/comfy/text_encoders/`.
- `scripts/build-sdcpp.sh` stays: `scripts/mac/run.sh` uses the same `sd-cli` for H3.
