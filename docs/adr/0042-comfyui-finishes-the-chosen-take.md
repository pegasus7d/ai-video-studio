# 0042 ComfyUI finishes the chosen take

Status: accepted (owner, 2026-12-27). Extends ADR 0041: ComfyUI is the finishing and control step after the main video engine, not an engine itself.

Decision: a `finish` stage takes each clip the film kept and gives back the same clip, finished: MiniMax H3 draws it again larger (`h3-upscale`), then it gets a film look (`film-look`: colour, halation, grain). compose plays the finished clip.

- **It never changes length, frame rate or sound.** A step whose result has another number of frames is thrown away.
- **Failing costs only the finish.** Without a GPU server the clip gets the look alone; when nothing works the film keeps the clip as it was.
- **The re-draw is light**: 4 steps over the last quarter of the noise, from the take itself, with the take's own words and pictures. Mickmumpitz's H3R-UPSCALE (MIT), without its realism LoRA, which works against a stylised look.
- **The upscale works in pieces of 68 frames** (`Comfyui-MMH3-UltimateUpscale`, MIT), so its memory does not grow with the clip.
- **Only the film-look folder of Mickmumpitz's node pack is installed.** It needs NumPy and OpenCV. The whole pack wants `ultralytics`, which reports usage, and hooks ComfyUI's queue.
- **Exact choreography** stays a separate workflow, `h3-depth`, for shots that need Blender's poses. Nothing calls it by itself.
