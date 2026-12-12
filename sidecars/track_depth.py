"""Relative depth of a clip (plan 07 §4.7, `depth` stage, S14; off unless a profile routes it).

Depth-Anything-V2 Small via transformers (depth-anything/Depth-Anything-V2-Small-hf,
Apache-2.0). Base and Large are CC-BY-NC: never loaded here.

Jobs: {unitId, clipPath, outPath, fps, longEdge, ffmpeg}
The file: a 16-bit grey FFV1 video, one frame per sample, nearer brighter, each frame
stretched to its own range (relative: orders points within a frame, nothing across).
Result: {frames, measured, width, height, peakMemoryGB}.

A still (`clipPath` an image, motion B) is one frame, and also two layers for 2.5D
parallax beside the file: `<out>.fg.png` (the near part, RGBA, feathered) and
`<out>.bg.png` (the rest, the near part inpainted), both at the image's own size and
edge-stretched by `MARGIN` each side so a slide never shows an edge. Result adds
{layers: {foreground, background}, ms}.
"""
from __future__ import annotations

import os
import subprocess
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

MODEL = "depth-anything/Depth-Anything-V2-Small-hf"
IMAGE_EXT = (".png", ".jpg", ".jpeg", ".webp")
# Each side, as a fraction of the width: the renderer draws layers this much wider (v2.ts `.px`).
MARGIN = 0.05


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


def predict(m: dict[str, Any], rgb: Any) -> Any:
    """Relative inverse depth at the frame's own size, as float32."""
    import torch

    with torch.inference_mode():
        pred = m["model"](**m["proc"](images=rgb, return_tensors="pt").to(m["device"])).predicted_depth
        pred = torch.nn.functional.interpolate(pred[:, None], size=rgb.shape[:2], mode="bicubic")[0, 0]
    return pred.float().cpu().numpy()


def encode(job: dict[str, Any], out: list[Any]) -> None:
    h, w = out[0].shape
    enc = subprocess.run(
        [job["ffmpeg"], "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray16le", "-s", f"{w}x{h}",
         "-r", str(job["fps"]), "-i", "-", "-c:v", "ffv1", "-pix_fmt", "gray16le", job["outPath"]],
        input=b"".join(d.astype("<u2").tobytes() for d in out), capture_output=True)
    if enc.returncode != 0:
        raise RuntimeError(f"ffmpeg: {enc.stderr.decode()[-500:]}")


def layers(rgb: Any, depth: Any) -> tuple[Any, Any]:
    """A still as two layers: the near part (RGBA) over the rest with the near part inpainted (RGB).

    Near: Otsu's split of depth, kept to 8–55% of the frame (else the nearest 30%), its
    edge feathered so it is not a cut-out line. Far: the hole (the near part, dilated)
    filled by OpenCV's Telea inpainting, so what the sliding near layer uncovers is
    plausible texture, not a hole or a ghost of the subject. Then both are edge-stretched
    by MARGIN each side.
    """
    import cv2
    import numpy as np

    d = depth.astype(np.float32)
    d = (d - d.min()) / max(float(d.max() - d.min()), 1e-6)
    u8 = np.round(d * 255).astype(np.uint8)
    t, _ = cv2.threshold(u8, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    near = u8 > t
    if not 0.08 <= near.mean() <= 0.55:
        near = d >= np.quantile(d, 0.7)
    mask = near.astype(np.uint8) * 255
    k = max(3, (min(mask.shape) // 100) | 1)
    alpha = cv2.GaussianBlur(mask, (k * 2 + 1, k * 2 + 1), 0)
    hole = cv2.dilate(mask, np.ones((k * 2 + 1, k * 2 + 1), np.uint8))
    rgb = np.ascontiguousarray(rgb[:, :, :3])
    bg = cv2.inpaint(rgb, hole, max(3, k), cv2.INPAINT_TELEA)
    pad = round(rgb.shape[1] * MARGIN)

    def stretch(a: Any) -> Any:
        return cv2.copyMakeBorder(a, 0, 0, pad, pad, cv2.BORDER_REPLICATE)

    return stretch(np.dstack([rgb, alpha])), stretch(bg)


def still(m: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
    import time

    import cv2

    from _track import peak_gb

    started = time.perf_counter()
    bgr = cv2.imread(job["clipPath"], cv2.IMREAD_COLOR)
    if bgr is None:
        raise RuntimeError(f"cannot read {job['clipPath']}")
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    h, w = rgb.shape[:2]
    scale = min(1.0, job["longEdge"] / max(h, w))
    small = rgb if scale >= 1.0 else cv2.resize(rgb, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)
    depth = cv2.resize(predict(m, small), (w, h), interpolation=cv2.INTER_CUBIC)
    fg, bg = layers(rgb, depth)
    base = job["outPath"].rsplit(".", 1)[0]
    paths = {"foreground": f"{base}.fg.png", "background": f"{base}.bg.png"}
    cv2.imwrite(paths["foreground"], cv2.cvtColor(fg, cv2.COLOR_RGBA2BGRA))
    cv2.imwrite(paths["background"], cv2.cvtColor(bg, cv2.COLOR_RGB2BGR))
    encode(job, [to_u16(depth)])
    return {"frames": 1, "measured": 1, "width": w, "height": h, "peakMemoryGB": peak_gb(),
            "layers": paths, "ms": round((time.perf_counter() - started) * 1000)}


def handle(m: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
    from _proto import log
    from _track import frames, peak_gb

    if job["clipPath"].lower().endswith(IMAGE_EXT):
        r = still(m, job)
        log(f"{job['unitId']}: still layered in {r['ms']} ms")
        return r
    out = [to_u16(predict(m, rgb)) for _, rgb in frames(job["clipPath"], job["fps"], job["longEdge"])]
    if not out:
        raise RuntimeError("no frames decoded")
    encode(job, out)
    h, w = out[0].shape
    log(f"{job['unitId']}: {len(out)} depth frames")
    return {"frames": len(out), "measured": len(out), "width": w, "height": h, "peakMemoryGB": peak_gb()}


if __name__ == "__main__":
    from _proto import serve

    sys.exit(serve(load, handle))
