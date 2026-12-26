# 0041 ComfyUI runs beside the studio, as a separate program

Status: accepted (owner, 2026-12-27). Extends ADR 0027 and 0039; replaces neither.

Decision: a ComfyUI workflow, kept as an API-format JSON in `workflows/comfy/`, can make a shot. `comfy/workflow` (the `video` stage) fills in its `{{slots}}`, posts it to a ComfyUI server and takes back the clip. The server is the Mac's, started for the job and stopped after it, or another machine's (`AVS_COMFY_URL`).

Why: new video models reach ComfyUI first, with a tested workflow. A workflow file costs less to try than a provider with its own runner.

What follows:
- **It is not the default for anything.** On the Mac it was no faster than sd.cpp, wanted about twice the memory, and its Wan2.2 clips were refused by the clip check (`docs/experiments.md`, `comfy`). It is for models sd.cpp does not run, and mostly for a Colab GPU.
- **GPL-3.0 stays on its side.** ComfyUI is a program we talk to over HTTP. It lives in `vendor/`, is not redistributed, and none of its code is imported.
- **Every pack is pinned and read first.** `scripts/comfy/install.sh` knows three and refuses any other name. ComfyUI-Manager is not installed: it fetches and runs code nobody here has read.
- **No duplicate weights.** `extra_model_paths.yaml` points at `models/`.
- **It starts with `--offline` and listens on 127.0.0.1**, on Colab too, where ssh carries the port. A ComfyUI server has no login, so a public tunnel would let anyone with the address run jobs on it.
- **It takes the machine's heavy lock** when it starts a server here; the Governor sees only its own process.
