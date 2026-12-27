# 0047 SeedVR2 is the default upscale; H3's official template paints a shot and can upscale inside it

Status: accepted (owner, 2026-12-27). Changes the default of ADR 0046. Upscaling itself stays off: no profile routes it.

- **SeedVR2 3B, by Comfy-Org's own workflow, is the finish stage's upscale.** It is the more used of the two official ones, the smaller download (4.0 GB), and it can bring the larger clip's colours back to the clip's own (`colorMatch`). RelayVSR and H3R-UPSCALE stay as options.
- **`comfy/workflow` paints a series' shots when its workflow does** (one with `{{seconds}}` and `{{shape}}`). Until now it refused every painted shot. The clip is kept as painted, with its sound; it is not made a loop. What the workflow cannot hold, a third picture or a recorded voice, is passed to the next tool.
- **H3's upscale inside the shot is a setting of that workflow, off as its author ships it.** It works on the latent, before the picture is decoded, so it is part of the painting and not of the finish.
- **A studio workflow's other values are settings too.** What holds a `{{name}}` is the shot's; the rest of the author's canvas can be set by slot name, and a wrong name is refused.
- **A film painted this way is asked about like any other above three units.** Its cost is scaled from sd.cpp's and said to be not measured.
- None of these has run on a GPU yet. They were checked against ComfyUI's own node list.
