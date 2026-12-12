"""S14 camera spike (plan 07 §4.7, §S14): does a planar homography hold an effect to the scene?

CPU OpenCV only, no model. Drives the estimator with EXACT synthetic camera motion over
the locked-off `wave` clip (pan, shake) and over frame 0 warped by its relative depth
(parallax, `evals/camera/wave-depth.png`, written once by camera_depth_spike.py), and
runs it on two real hand-held clips that have no labels. See docs/experiments.md,
`camera` spike, for the criteria.

Drift = per sampled frame, the worst of four quarter-points of the anchor frame carried
by the estimate against where the scene point truly is, as a share of the width.

  sidecars/.venv/bin/python -I scripts/experiments/camera_spike.py [--fps 15] [--json out.json]
      [--real owner-07,owner-08,owner-09]

`--real` adds `track` cases by id (their clip from evals/track/cases.json): with no
background-point labels they report share locked, inliers and when it first let go —
enough for the parallax half of the gate (it must go `unresolved`), not for drift.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "sidecars"))
from track_camera import track  # noqa: E402

W, H, SECONDS = 1280, 720, 5.0
QUARTERS = np.float32([[W / 4, H / 4], [3 * W / 4, H / 4], [W / 4, 3 * H / 4], [3 * W / 4, 3 * H / 4]])


def source(path: str) -> list[np.ndarray]:
    cap = cv2.VideoCapture(path)
    out = []
    while True:
        ok, bgr = cap.read()
        if not ok:
            break
        out.append(bgr)
    return out


def motion_masks(frames: list[np.ndarray]) -> list[np.ndarray]:
    """The person's moving pixels in a locked-off clip: what differs from its median frame."""
    gray = np.stack([cv2.cvtColor(cv2.resize(f, (480, 270)), cv2.COLOR_BGR2GRAY) for f in frames]).astype(np.int16)
    med = np.median(gray, axis=0)
    k = np.ones((15, 15), np.uint8)
    return [cv2.resize(cv2.dilate((np.abs(g - med) > 25).astype(np.uint8) * 255, k), frames[0].shape[1::-1]) for g in gray]


def affine(c_src: tuple[float, float], deg: float) -> np.ndarray:
    """Source -> output: rotate by `deg` about the crop centre `c_src`, put it at the output centre."""
    m = cv2.getRotationMatrix2D(c_src, deg, 1.0)
    m[:, 2] += np.array([W / 2, H / 2]) - np.array(c_src)
    return np.vstack([m, [0, 0, 1]])


def moving_camera(kind: str, frames: list[np.ndarray], masks: list[np.ndarray], fps: float):
    """(frames, masks, truth) where truth(i, pts) is where anchor points are in frame i."""
    n = min(len(frames), int(SECONDS * fps))
    rng = np.random.default_rng(7)
    if kind == "pan":
        mats = [affine((W / 2 + 128 * i / fps, 540), 0) for i in range(n)]
    else:  # shake: a smoothed random walk, then scaled to ±24 px and ±1.5°
        walk = np.cumsum(rng.normal(size=(n, 3)), axis=0)
        walk = cv2.GaussianBlur(walk, (1, 9), 0) if n > 9 else walk
        walk = (walk - walk.mean(0)) / np.abs(walk - walk.mean(0)).max(0)
        mats = [affine((960 + 24 * x, 540 + 24 * y), 1.5 * r) for x, y, r in walk]
    out = [cv2.warpAffine(frames[i], mats[i][:2], (W, H)) for i in range(n)]
    out_masks = [cv2.warpAffine(masks[i], mats[i][:2], (W, H)) for i in range(n)]

    def truth(i: int, pts: np.ndarray) -> np.ndarray:
        return cv2.perspectiveTransform(pts.reshape(-1, 1, 2), mats[i] @ np.linalg.inv(mats[0])).reshape(-1, 2)
    return out, out_masks, truth


def parallax(frame: np.ndarray, depth: np.ndarray, fps: float):
    """A sideways slide past a non-planar scene: a pixel's shift grows with its nearness."""
    n = int(SECONDS * fps)
    near = cv2.resize(depth.astype(np.float32) / 65535, frame.shape[1::-1])
    ys, xs = np.mgrid[0:H, 0:W].astype(np.float32)
    o = (320.0, 180.0)

    def shift(i: int, d: np.ndarray) -> np.ndarray:
        return 128 * i / fps * (0.2 + 0.8 * d)

    out = []
    for i in range(n):
        sx = xs + o[0]
        d = cv2.remap(near, sx, ys + o[1], cv2.INTER_LINEAR)
        out.append(cv2.remap(frame, sx + shift(i, d), ys + o[1], cv2.INTER_LINEAR))

    def truth(i: int, pts: np.ndarray) -> np.ndarray:
        res = []
        for x0, y0 in pts:
            s = x0 + o[0]
            x = x0
            for _ in range(20):  # x + o + shift(d(x + o)) = s, by fixed point
                d = float(cv2.getRectSubPix(near, (1, 1), (x + o[0], y0 + o[1]))[0, 0])
                x = s - o[0] - float(shift(i, np.float32(d)))
            res.append([x, y0])
        return np.float32(res)
    return out, [np.zeros((H, W), np.uint8)] * n, truth


def score(name: str, frames: list[np.ndarray], masks: list[np.ndarray] | None, truth, fps: float, step: int) -> dict:
    idx = list(range(0, len(frames), step))
    t0 = time.time()
    res = track([frames[i] for i in idx], None if masks is None else [masks[i] for i in idx])
    secs = time.time() - t0
    errs, worst_measured = [], 0.0
    for k, r in zip(idx, res):
        if truth is None:
            continue
        true = truth(k, QUARTERS)
        if r["status"] != "measured":
            continue
        est = cv2.perspectiveTransform(QUARTERS.reshape(-1, 1, 2), np.array(r["anchorToFrame"])).reshape(-1, 2)
        e = float(np.max(np.linalg.norm(est - true, axis=1)) / W)
        errs.append(e)
        worst_measured = max(worst_measured, e)
    measured = [r for r in res if r["status"] == "measured"]
    fitted = [r for r in measured if "inlierRatio" in r]  # the anchor frame is itself, with no fit
    reasons = sorted({r["reason"] for r in res if r["status"] != "measured"})
    first_unresolved = next((i for i, r in enumerate(res) if r["status"] != "measured"), None)
    return {
        "case": name, "frames": len(res), "measured": len(measured),
        "firstUnresolvedS": None if first_unresolved is None else round(first_unresolved * step / fps, 2),
        "maxDriftOfWidth": round(worst_measured, 4) if truth is not None else None,
        "medianDriftOfWidth": round(float(np.median(errs)), 4) if errs else None,
        "inlierRatio": [round(min(r["inlierRatio"] for r in fitted), 3), round(float(np.median([r["inlierRatio"] for r in fitted])), 3)] if fitted else None,
        "medianResidualPx": round(float(np.median([r["medianResidualPx"] for r in fitted])), 2) if fitted else None,
        "keyframes": sum(1 for r in res if r.get("keyframe")),
        "reasons": reasons, "secondsPerSecond": round(secs / (len(frames) / 30.0), 2),
    }


def main() -> None:
    fps = float(sys.argv[sys.argv.index("--fps") + 1]) if "--fps" in sys.argv else 15.0
    step = max(1, round(30 / fps))
    wave = source("evals/track/clips/wave.webm")
    masks = motion_masks(wave)
    rows = []
    for kind in ("pan", "shake"):
        frames, mm, truth = moving_camera(kind, wave, masks, 30.0)
        rows.append(score(f"{kind} (all features)", frames, None, truth, 30.0, step))
        rows.append(score(f"{kind} (person masked)", frames, mm, truth, 30.0, step))
    depth_png = Path("evals/camera/wave-depth.png")
    if depth_png.exists():
        frames, mm, truth = parallax(wave[0], cv2.imread(str(depth_png), cv2.IMREAD_UNCHANGED), 30.0)
        rows.append(score("parallax", frames, None, truth, 30.0, step))
    cases = {c["id"]: c for c in json.loads(Path("evals/track/cases.json").read_text())["cases"]}
    real = ["held-camera", "juggling"]
    if "--real" in sys.argv:
        real += sys.argv[sys.argv.index("--real") + 1].split(",")
    for cid in real:
        frames = [cv2.resize(f, (W, H)) if f.shape[1] > f.shape[0] else cv2.resize(f, (H * f.shape[1] // f.shape[0], H))
                  for f in source(f"evals/track/{cases[cid]['clip']}")]
        rows.append(score(f"{cid} (real, no labels)", frames, None, None, 30.0, step))
    for r in rows:
        print(json.dumps(r))
    if "--json" in sys.argv:
        Path(sys.argv[sys.argv.index("--json") + 1]).write_text(json.dumps(rows, indent=2) + "\n")


if __name__ == "__main__":
    main()
