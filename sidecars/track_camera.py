"""The camera's path through a clip (plan 07 §4.7, `camera` stage): a planar homography per frame.

Each sampled frame is registered to the shot's anchor frame with ORB features and a
RANSAC homography. It locks an element to a distant or flat background through pans,
tilts and hand shake; it is NOT a 3D solve, and where matches do not fit one plane
(parallax, a cut) the frame is `unresolved` with the reason, never a guessed matrix.

Origin: `estimate` is adapted from OpenMotion's
skills/openmotion-recreate/scripts/register_motion.py (commit e71c2b6, Apache-2.0,
licence text in sidecars/LICENSE.openmotion). Changes: whole frame instead of a
region, a mask instead of exclusion boxes, ORB 3000 features, the convexity check and
point pairs dropped, and `track` (keyframes, re-anchoring after a cut) is ours.

Jobs: {unitId, clipPath, outPath, fps, longEdge}
The file: {fps, width, height, frames: [{tMs, status, reason?, anchorMs?, anchorToFrame?,
inliers?, inlierRatio?, residualPx?}]}, the matrix in fractions of the frame, so it
holds at any render size. Result: {frames, measured, width, height, peakMemoryGB}.
"""
from __future__ import annotations

import json
import os
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

MIN_INLIERS = 12
# Below this share of matches on one plane, the scene is not one plane as seen.
MIN_RATIO = 0.5
# A keyframe is replaced once a frame keeps less than this share of its first inliers.
REFRESH = 0.5


def estimate(anchor: Any, frame: Any, mask_a: Any = None, mask_b: Any = None) -> dict[str, Any]:
    """The homography carrying anchor pixels to frame pixels, or `unresolved` and why.

    Masks are 255 where the PERSON is: their features are left out, since a person
    moves on their own and the camera is read from the background.
    """
    import cv2
    import numpy as np

    orb = cv2.ORB_create(nfeatures=3000, fastThreshold=10)
    feats = []
    for img, person in ((anchor, mask_a), (frame, mask_b)):
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if img.ndim == 3 else img
        keep = None if person is None else cv2.bitwise_not(cv2.threshold(person, 127, 255, cv2.THRESH_BINARY)[1])
        feats.append(orb.detectAndCompute(gray, keep))
    (ka, da), (kb, db) = feats
    if da is None or db is None or len(ka) < 2 or len(kb) < 2:
        return {"status": "unresolved", "reason": f"fewer than {MIN_INLIERS} inliers: no features to match"}
    pairs = cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(da, db, k=2)
    good = [p[0] for p in pairs if len(p) == 2 and p[0].distance < 0.75 * p[1].distance]
    if len(good) < MIN_INLIERS:
        return {"status": "unresolved", "reason": f"fewer than {MIN_INLIERS} inliers: {len(good)} matches", "matches": len(good)}
    pa = np.float32([ka[m.queryIdx].pt for m in good])
    pb = np.float32([kb[m.trainIdx].pt for m in good])
    h, sel = cv2.findHomography(pa, pb, cv2.RANSAC, 3.0, maxIters=5000, confidence=0.995)
    if h is None or sel is None or not np.isfinite(h).all() or abs(h[2, 2]) < 1e-10:
        return {"status": "unresolved", "reason": "no finite homography fits the matches"}
    sel = sel.ravel().astype(bool)
    inliers, ratio = int(sel.sum()), float(sel.mean())
    if inliers < MIN_INLIERS:
        return {"status": "unresolved", "reason": f"fewer than {MIN_INLIERS} inliers: {inliers}", "inliers": inliers}
    if ratio < MIN_RATIO:
        return {"status": "unresolved", "reason": f"matches do not fit one plane (parallax?): {ratio:.2f} on it",
                "inliers": inliers, "inlierRatio": round(ratio, 3)}
    h = h / h[2, 2]
    proj = cv2.perspectiveTransform(pa[sel].reshape(-1, 1, 2), h).reshape(-1, 2)
    resid = float(np.median(np.linalg.norm(proj - pb[sel], axis=1)))
    return {"status": "measured", "anchorToFrame": h.tolist(), "inliers": inliers,
            "inlierRatio": round(ratio, 3), "medianResidualPx": round(resid, 3)}


def track(frames: list[Any], masks: list[Any] | None) -> list[dict[str, Any]]:
    """Every frame against the anchor, through keyframes, re-anchoring after a lost stretch.

    A frame is registered to the current keyframe and chained: anchor->frame =
    keyframe->frame @ anchor->keyframe. When it keeps under REFRESH of the keyframe's
    first inliers it becomes the keyframe. A frame that fits neither the keyframe nor
    the frame before it is `unresolved`; the next frame that fits its predecessor starts
    a new anchor (a cut, or the end of a parallax stretch) — `anchor` says which.
    """
    import numpy as np

    m = (lambda i: None) if masks is None else (lambda i: masks[i])
    out: list[dict[str, Any]] = []
    anchor = kf = 0
    kf_h, kf_inliers = np.eye(3), None
    for i, frame in enumerate(frames):
        if i == 0:
            out.append({"status": "measured", "anchorToFrame": np.eye(3).tolist(), "anchor": anchor, "keyframe": True})
            continue
        r = estimate(frames[kf], frame, m(kf), m(i))
        if r["status"] != "measured" and kf != i - 1 and out[i - 1]["status"] == "measured":
            # Too far from the keyframe: hop through the frame before.
            kf, kf_h, kf_inliers = i - 1, np.array(out[i - 1]["anchorToFrame"]), None
            out[i - 1]["keyframe"] = True
            r = estimate(frames[kf], frame, m(kf), m(i))
        if r["status"] != "measured":
            if out[i - 1]["status"] != "measured":
                # Lost on the frame before as well: try this frame as the next anchor.
                anchor = kf = i
                kf_h, kf_inliers = np.eye(3), None
            out.append({**r, "anchor": None})
            continue
        if kf == anchor and out[kf]["status"] != "measured":
            # The frame tried as an anchor holds: it is one.
            out[kf] = {"status": "measured", "anchorToFrame": np.eye(3).tolist(), "anchor": anchor, "keyframe": True}
        h = np.array(r["anchorToFrame"]) @ kf_h
        out.append({**r, "anchorToFrame": (h / h[2, 2]).tolist(), "anchor": anchor})
        kf_inliers = kf_inliers or r["inliers"]
        if r["inliers"] < REFRESH * kf_inliers:
            kf, kf_h, kf_inliers = i, h / h[2, 2], None
            out[-1]["keyframe"] = True
    return out


def load() -> Any:
    import cv2

    return cv2


def handle(_cv2: Any, job: dict[str, Any]) -> dict[str, Any]:
    import numpy as np
    from _proto import log
    from _track import frames as sampled, peak_gb

    times, imgs = [], []
    for ms, rgb in sampled(job["clipPath"], job["fps"], job["longEdge"]):
        times.append(ms)
        imgs.append(rgb[:, :, ::-1].copy())
    if not imgs:
        raise RuntimeError("no frames decoded")
    h, w = imgs[0].shape[:2]
    s, s_inv = np.diag([w, h, 1.0]), np.diag([1 / w, 1 / h, 1.0])
    rows = []
    for ms, r in zip(times, track(imgs, None)):
        row: dict[str, Any] = {"tMs": ms, "status": r["status"]}
        if r["status"] == "measured":
            hn = s_inv @ np.array(r["anchorToFrame"]) @ s
            row.update(anchorMs=times[r["anchor"]], anchorToFrame=[[round(v, 6) for v in rr] for rr in (hn / hn[2, 2]).tolist()],
                       **{k: r[k] for k in ("inliers", "inlierRatio", "medianResidualPx") if k in r})
        else:
            row["reason"] = r["reason"]
        rows.append(row)
    with open(job["outPath"], "w") as f:
        json.dump({"fps": job["fps"], "width": w, "height": h, "frames": rows}, f)
    measured = sum(1 for r in rows if r["status"] == "measured")
    log(f"{job['unitId']}: {measured}/{len(rows)} frames locked")
    return {"frames": len(rows), "measured": measured, "width": w, "height": h, "peakMemoryGB": peak_gb()}


if __name__ == "__main__":
    from _proto import serve

    sys.exit(serve(load, handle))
