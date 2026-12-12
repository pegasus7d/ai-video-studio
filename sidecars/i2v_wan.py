"""Image-to-video: Wan2.2-TI2V-5B on MLX (ADR 0027). Batch JSONL in, JSONL out (ADR 0002).

One job an animated beat: the beat's still (the first frame), a prompt, a seed and the
model's own size; out the model's clip at `rawPath`, then ffmpeg fills it to the shot
with the argv the provider built (`src/shared/animate.ts` `fillArgs`) into `outPath`.

Code: Blaizzy/mlx-video (MIT), pinned 87db56a in requirements.txt; we call its
`generate_video` and copy nothing. Weights: Wan-AI/Wan2.2-TI2V-5B (Apache-2.0,
revision 921dbaf), converted once to `AVS_WAN_MODEL_DIR` (docs/08-running.md).
"""
from __future__ import annotations

import os
import subprocess
import sys
import time
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _proto import log, serve  # noqa: E402


def load() -> Any:
    model_dir = os.environ.get("AVS_WAN_MODEL_DIR", "")
    if not os.path.isdir(model_dir):
        raise FileNotFoundError(f"no converted model at {model_dir!r} — see docs/08-running.md, image-to-video")
    from mlx_video.models.wan_2.generate import generate_video
    return model_dir, generate_video


def handle(model: Any, job: dict[str, Any]) -> dict[str, Any]:
    import mlx.core as mx

    # ponytail: generate_video loads the weights on every call; a clip costs minutes, the
    # load seconds. Hold the pipeline across jobs if the eval shows the load matters.
    model_dir, generate_video = model
    if hasattr(mx, "reset_peak_memory"):
        mx.reset_peak_memory()
    t0 = time.monotonic()
    generate_video(
        model_dir=model_dir, prompt=job["prompt"], image=job["imagePath"],
        width=job["width"], height=job["height"], num_frames=job["frames"],
        steps=job.get("steps"), guide_scale=job.get("guideScale"),
        seed=job["seed"], output_path=job["rawPath"],
    )
    took = time.monotonic() - t0
    log(f"{job['unitId']}: {job['frames']} frames in {took:.0f}s")
    done = subprocess.run([job["ffmpeg"], "-hide_banner", "-loglevel", "error", *job["fill"]], check=False)
    if done.returncode != 0:
        raise RuntimeError(f"ffmpeg fill exited {done.returncode}")
    return {
        "clipPath": job["outPath"], "frames": job["frames"],
        "msPerFrame": round(took * 1000 / job["frames"], 1),
        "seconds": round(took, 1),
        "peakMemoryGB": round(mx.get_peak_memory() / 1e9, 3),
    }


if __name__ == "__main__":
    raise SystemExit(serve(load, handle))
