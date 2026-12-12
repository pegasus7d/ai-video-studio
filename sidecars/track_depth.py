"""Relative depth of a clip (plan 07 §4.7, `depth` stage, S14; off unless a profile routes it).

Depth-Anything-V2 Small via transformers (depth-anything/Depth-Anything-V2-Small-hf,
Apache-2.0). Base and Large are CC-BY-NC: never loaded here.

Jobs: {unitId, clipPath, outPath, fps, longEdge, ffmpeg}
The file: a 16-bit grey FFV1 video, one frame per sample, nearer brighter, each frame
stretched to its own range (relative: orders points within a frame, nothing across).
Result: {frames, measured, width, height, peakMemoryGB}.
"""
from __future__ import annotations

import os
import subprocess
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

MODEL = "depth-anything/Depth-Anything-V2-Small-hf"


def to_u16(depth: Any) -> Any:
    """Relative inverse depth (larger nearer) -> uint16 over the frame's own range."""
    import numpy as np

    lo, hi = float(depth.min()), float(depth.max())
    if hi - lo < 1e-9:
        return np.zeros(depth.shape, np.uint16)
    return np.round((depth - lo) / (hi - lo) * 65535).astype(np.uint16)


def load() -> Any:
    import torch
    from transformers import AutoImageProcessor, AutoModelForDepthEstimation

    from _proto import log

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    log(f"loading {MODEL} on {device}")
    return {"proc": AutoImageProcessor.from_pretrained(MODEL),
            "model": AutoModelForDepthEstimation.from_pretrained(MODEL).to(device).eval(), "device": device}


def handle(m: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
    import torch

    from _proto import log
    from _track import frames, peak_gb

    out = []
    for _, rgb in frames(job["clipPath"], job["fps"], job["longEdge"]):
        with torch.inference_mode():
            pred = m["model"](**m["proc"](images=rgb, return_tensors="pt").to(m["device"])).predicted_depth
            pred = torch.nn.functional.interpolate(pred[:, None], size=rgb.shape[:2], mode="bicubic")[0, 0]
        out.append(to_u16(pred.float().cpu().numpy()))
    if not out:
        raise RuntimeError("no frames decoded")
    h, w = out[0].shape
    enc = subprocess.run(
        [job["ffmpeg"], "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray16le", "-s", f"{w}x{h}",
         "-r", str(job["fps"]), "-i", "-", "-c:v", "ffv1", "-pix_fmt", "gray16le", job["outPath"]],
        input=b"".join(d.astype("<u2").tobytes() for d in out), capture_output=True)
    if enc.returncode != 0:
        raise RuntimeError(f"ffmpeg: {enc.stderr.decode()[-500:]}")
    log(f"{job['unitId']}: {len(out)} depth frames")
    return {"frames": len(out), "measured": len(out), "width": w, "height": h, "peakMemoryGB": peak_gb()}


if __name__ == "__main__":
    from _proto import serve

    sys.exit(serve(load, handle))
