"""Shot cuts with PySceneDetect's content detector (BSD-3-Clause), plan 07 §4.7 `shots`.

Also says which shot RESUMES an earlier one (a cut away and back): tracking restarts at
every cut, and an effect anchored in shot 1 can pick up again in shot 3.

Jobs: {unitId, clipPath, outPath, threshold}
Result: {cuts: [ms], resumes: {shotIndex: earlierIndex}}
"""
from __future__ import annotations

import os
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _proto import serve  # noqa: E402

# Colour histograms this alike mean the same setup (correlation, 1.0 = identical).
SAME_SETUP = 0.9


def load() -> Any:
    import scenedetect

    return scenedetect


def hist_at(cap: Any, ms: float) -> Any:
    import cv2

    cap.set(cv2.CAP_PROP_POS_MSEC, ms)
    ok, bgr = cap.read()
    if not ok:
        return None
    h = cv2.calcHist([cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)], [0, 1], None, [32, 32], [0, 180, 0, 256])
    return cv2.normalize(h, h)


def handle(sd: Any, job: dict[str, Any]) -> dict[str, Any]:
    import cv2

    scenes = sd.detect(job["clipPath"], sd.ContentDetector(threshold=job["threshold"]))
    cuts = [int(round(start.get_seconds() * 1000)) for start, _ in scenes[1:]]
    resumes: dict[str, int] = {}
    if len(scenes) > 2:
        cap = cv2.VideoCapture(job["clipPath"])
        hists = [hist_at(cap, (s.get_seconds() + e.get_seconds()) * 500) for s, e in scenes]
        cap.release()
        for i, h in enumerate(hists):
            for j in range(i - 1):  # an adjacent shot is a cut, not a return
                if h is not None and hists[j] is not None and cv2.compareHist(h, hists[j], cv2.HISTCMP_CORREL) > SAME_SETUP:
                    resumes[str(i)] = j
                    break
    return {"cuts": cuts, "resumes": resumes}


if __name__ == "__main__":
    sys.exit(serve(load, handle))
