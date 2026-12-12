"""The talking presenter: LivePortrait on MLX (ADR 0026). Batch JSONL in, JSONL out (ADR 0002).

One job a beat: the presenter's front portrait plus one drive value a frame (lip, blink,
pitch, yaw, roll — computed by `src/shared/character/drive.ts`), out a silent 512x512 H.264
clip and the 512x512 still it starts and ends on.

Code: vanch007/mlx-liveportrait (MIT), pinned e789d64 in requirements.txt. Weights:
vanch007/LivePortrait-MLX (MIT), at a pinned revision; the crop path loads exactly
feature_extractor, motion_extractor, warping_module and spade_generator .safetensors.
No face detector is loaded: the portrait is generated already framed, so InsightFace
(non-commercial) never enters. Never use the port's `v2v` path (AGPL/GPL assets).

`offsets()` is copied from upstream LivePortrait, src/gradio_pipeline.py at 9b294b3
(MIT, Copyright (c) 2024 Kuaishou Visual Generation and Interaction Center):
`update_delta_new_lip_variation_three` (lip close <-> open) and the blink half of
`update_delta_new_eyeball_direction`. Changed: numpy instead of torch, one function.
"""
from __future__ import annotations

import os
import statistics
import subprocess
import sys
import time
from typing import Any

import numpy as np

# Not named mlx_liveportrait.py: with this directory first on sys.path, that would import itself.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _proto import log, serve  # noqa: E402

SIZE = 512


def offsets(expression: np.ndarray, lip: float, blink: float) -> np.ndarray:
    """The portrait's expression keypoints (1, 21, 3) with the mouth opened and the lids lowered."""
    e = np.array(expression, dtype=np.float32, copy=True)
    e[0, 19, 1] += lip * 0.001
    e[0, 19, 2] += lip * 0.0001
    e[0, 17, 1] += lip * -0.0001
    e[0, 11, 1] += blink * -0.001
    e[0, 13, 1] += blink * 0.0003
    e[0, 15, 1] += blink * -0.001
    e[0, 16, 1] += blink * 0.0003
    return e


def square(img: np.ndarray) -> np.ndarray:
    import cv2
    h, w = img.shape[:2]
    s = min(h, w)
    y, x = (h - s) // 2, (w - s) // 2
    return cv2.resize(img[y:y + s, x:x + s], (SIZE, SIZE), interpolation=cv2.INTER_AREA)


def load() -> Any:
    from mlx_liveportrait import LivePortraitPipeline
    return LivePortraitPipeline.from_pretrained(
        os.environ.get("AVS_LP_REPO", "vanch007/LivePortrait-MLX"),
        revision=os.environ.get("AVS_LP_REVISION") or None, log_fn=log)


def handle(pipe: Any, job: dict[str, Any]) -> dict[str, Any]:
    import cv2
    import mlx.core as mx

    src = cv2.imread(job["portraitPath"])
    if src is None:
        raise ValueError(f"cannot read {job['portraitPath']}")
    still = square(src)
    cv2.imwrite(job["stillPath"], still)
    state = pipe.extract_source(still)
    d = job["drive"]
    fps = job["fps"]

    enc = subprocess.Popen(
        [job["ffmpeg"], "-y", "-hide_banner", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24",
         "-s", f"{SIZE}x{SIZE}", "-r", str(fps), "-i", "-", "-c:v", "libx264", "-preset", "medium",
         "-crf", "18", "-pix_fmt", "yuv420p", job["outPath"]],
        stdin=subprocess.PIPE)
    per_frame: list[float] = []
    try:
        for k in range(len(d["lip"])):
            t0 = time.monotonic()
            motion = {
                "pitch": float(np.asarray(state["pitch"]).ravel()[0]) + d["pitch"][k],
                "yaw": float(np.asarray(state["yaw"]).ravel()[0]) + d["yaw"][k],
                "roll": float(np.asarray(state["roll"]).ravel()[0]) + d["roll"][k],
                "expression": offsets(state["expression"], d["lip"][k], d["blink"][k]),
            }
            frame = pipe.synthesize_from_source(state, motion, expression_only=False)
            per_frame.append(time.monotonic() - t0)
            assert enc.stdin is not None
            enc.stdin.write(np.ascontiguousarray(frame).tobytes())
    finally:
        if enc.stdin is not None:
            enc.stdin.close()
        code = enc.wait()
    if code != 0:
        raise RuntimeError(f"ffmpeg exited {code}")

    each = [round(t * 1000, 1) for t in per_frame]
    ms = sorted(each)
    return {
        "msEach": each,
        "clipPath": job["outPath"], "stillPath": job["stillPath"], "frames": len(ms),
        "msPerFrame": round(statistics.median(ms), 1),
        "p95MsPerFrame": round(ms[max(0, int(len(ms) * 0.95) - 1)], 1),
        "peakMemoryGB": round(mx.get_peak_memory() / 1e9, 3),
    }


if __name__ == "__main__":
    raise SystemExit(serve(load, handle))
