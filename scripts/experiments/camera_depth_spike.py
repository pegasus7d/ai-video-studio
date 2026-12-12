"""S14 depth spike (plan 07 §4.7, §S14): one depth model on five frames of a locked-off clip.

Depth-Anything-V2 **Small** through transformers (depth-anything/Depth-Anything-V2-Small-hf,
Apache-2.0; Base and Large are CC-BY-NC and never used). Measures the four criteria in
docs/experiments.md (`camera` spike): stability of the background across frames, the
person read as nearer, speed at 5 fps sampling, peak memory. Also writes frame 0's
relative depth as a 16-bit PNG, the fixed stimulus `camera_spike.py` makes its parallax
clip from, so that spike never needs the model.

  sidecars/.venv/bin/python -I scripts/experiments/camera_depth_spike.py [clip] [--out evals/camera]
"""
from __future__ import annotations

import json
import resource
import sys
import time
from pathlib import Path

import cv2
import numpy as np

MODEL = "depth-anything/Depth-Anything-V2-Small-hf"
TIMES = (0.0, 0.5, 1.0, 1.5, 2.0)


def read_all(path: str, long_edge: int = 720) -> tuple[list[np.ndarray], float]:
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    out = []
    while True:
        ok, bgr = cap.read()
        if not ok:
            break
        h, w = bgr.shape[:2]
        s = min(1.0, long_edge / max(h, w))
        out.append(cv2.resize(bgr, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA))
    return out, fps


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    clip = args[0] if args else "evals/track/clips/wave.webm"
    out_dir = Path(sys.argv[sys.argv.index("--out") + 1]) if "--out" in sys.argv else Path("evals/camera")
    frames, fps = read_all(clip)
    gray = np.stack([cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in frames]).astype(np.int16)
    median = np.median(gray, axis=0)
    moving = [cv2.dilate((np.abs(g - median) > 25).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0 for g in gray]
    ever = cv2.dilate(np.any(moving, axis=0).astype(np.uint8), np.ones((41, 41), np.uint8)) > 0
    picks = [min(len(frames) - 1, round(t * fps)) for t in TIMES]

    import torch
    from transformers import AutoImageProcessor, AutoModelForDepthEstimation

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    t0 = time.time()
    proc = AutoImageProcessor.from_pretrained(MODEL)
    model = AutoModelForDepthEstimation.from_pretrained(MODEL).to(device).eval()
    load_ms = round((time.time() - t0) * 1000)
    depths, infer_ms = [], []
    for i in picks:
        rgb = cv2.cvtColor(frames[i], cv2.COLOR_BGR2RGB)
        t1 = time.time()
        with torch.inference_mode():
            pred = model(**proc(images=rgb, return_tensors="pt").to(device)).predicted_depth
            pred = torch.nn.functional.interpolate(pred[:, None], size=rgb.shape[:2], mode="bicubic")[0, 0]
        depths.append(pred.float().cpu().numpy())  # relative inverse depth: larger is nearer
        infer_ms.append(round((time.time() - t1) * 1000))
    gpu = torch.mps.driver_allocated_memory() if device == "mps" else 0
    peak = round((resource.getrusage(resource.RUSAGE_SELF).ru_maxrss + gpu) / 1e9, 2)

    bg = ~ever
    d0 = depths[0]
    drift = []
    for d in depths[1:]:
        a, b = np.polyfit(d[bg], d0[bg], 1)
        drift.append(float(np.median(np.abs(a * d[bg] + b - d0[bg])) / np.median(np.abs(d0[bg]))))
    nearer = []
    for d, i in zip(depths, picks):
        person = moving[i] & ever
        if person.sum() > 0:
            nearer.append(float((d[person] > np.median(d[bg])).mean()))
    per_frame = float(np.median(infer_ms))
    report = {
        "clip": clip, "model": MODEL, "device": device, "frames": picks, "loadMs": load_ms, "inferMs": infer_ms,
        "secondsPerSecondAt5fps": round(per_frame * 5 / 1000, 2), "peakGB": peak,
        "backgroundDrift": [round(x, 4) for x in drift], "personNearer": [round(x, 3) for x in nearer],
        "backgroundShare": round(float(bg.mean()), 3),
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    lo, hi = np.percentile(d0, 1), np.percentile(d0, 99)
    cv2.imwrite(str(out_dir / "wave-depth.png"), (np.clip((d0 - lo) / (hi - lo), 0, 1) * 65535).astype(np.uint16))
    (out_dir / "depth-spike.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
