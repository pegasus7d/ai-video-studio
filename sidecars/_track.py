"""What the footage-analysis sidecars share: sampled frames, and an honest peak memory."""
from __future__ import annotations

import resource
import sys
from typing import Any, Iterator


def frames(path: str, fps: float, long_edge: int) -> Iterator[tuple[int, Any]]:
    """RGB frames at `fps`, the long edge scaled down to `long_edge` (never up).

    Sampled by timestamp, not by index, so a variable-frame-rate phone clip yields the
    frame on screen at each sample time. OpenCV applies the clip's rotation itself.
    """
    import cv2

    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        raise RuntimeError(f"cannot open {path}")
    step = 1000.0 / fps
    next_ms = 0.0
    last: tuple[int, Any] | None = None
    while True:
        ok, bgr = cap.read()
        if not ok:
            break
        t = cap.get(cv2.CAP_PROP_POS_MSEC)
        if t + 0.5 < next_ms:
            continue
        h, w = bgr.shape[:2]
        scale = min(1.0, long_edge / max(h, w))
        if scale < 1.0:
            bgr = cv2.resize(bgr, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)
        ms = int(round(next_ms))
        # Timestamps must strictly increase for whoever tracks across frames.
        if last is None or ms > last[0]:
            last = (ms, cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
            yield last
        while next_ms <= t + 0.5:
            next_ms += step
    cap.release()


def peak_gb() -> float:
    """Peak resident memory of this process, plus what torch holds on the GPU.

    `ru_maxrss` is bytes on macOS. It misses Metal allocations (CLAUDE.md), so torch's
    own MPS figure is added when torch is loaded.
    """
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    gpu = 0
    torch = sys.modules.get("torch")
    if torch is not None and torch.backends.mps.is_available():
        gpu = torch.mps.driver_allocated_memory()
    return round((rss + gpu) / 1e9, 2)
