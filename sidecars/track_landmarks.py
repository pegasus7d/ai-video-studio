"""Hands and body pose from a clip, with MediaPipe Tasks (plan 07 §4.7, `landmarks` stage).

Models (Apache-2.0, per their Hugging Face cards, checked 2026-12-12):
litert-community/MediaPipe-HandLandmarker-Full and MediaPipe-PoseLandmarker-Lite.

Measurement, never a guess: a sampled frame with no hand is `unresolved` with a reason,
and carries no hand points. Pose is kept on every frame it was found, so a consumer can
back a lost hand with the pose wrist (a fist or a hand seen from behind).

Jobs: {unitId, clipPath, outPath, fps, longEdge}
Result: {frames, measured, width, height, peakMemoryGB}; the tracks are in outPath (JSON).
"""
from __future__ import annotations

import json
import os
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _proto import log, serve  # noqa: E402
from _track import frames, peak_gb  # noqa: E402

HAND = ("litert-community/MediaPipe-HandLandmarker-Full", "hand_landmarker.task")
POSE = ("litert-community/MediaPipe-PoseLandmarker-Lite", "pose_landmarker_lite.task")
# Pose indices of the face (nose, eyes, ears, mouth) and the two wrists.
FACE = range(0, 11)
WRIST = {"L": 15, "R": 16}


def load() -> Any:
    from huggingface_hub import hf_hub_download

    log("loading MediaPipe hand + pose landmarkers")
    return {"hand": hf_hub_download(*HAND), "pose": hf_hub_download(*POSE)}


def landmarkers(paths: dict[str, str]) -> tuple[Any, Any]:
    """A fresh pair per clip: VIDEO mode needs timestamps that only ever increase."""
    from mediapipe.tasks.python import BaseOptions, vision

    hand = vision.HandLandmarker.create_from_options(vision.HandLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=paths["hand"]),
        running_mode=vision.RunningMode.VIDEO, num_hands=2))
    pose = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=paths["pose"]),
        running_mode=vision.RunningMode.VIDEO))
    return hand, pose


def side_of(wrist: tuple[float, float], pose: list[list[float]] | None, label: str) -> tuple[str, str]:
    """The person's own left or right: from the nearer pose wrist when there is a pose.

    MediaPipe's handedness assumes a mirrored selfie image, which a phone's back camera
    is not, so its label is only the fallback and the frame says which was used.
    """
    if pose is None:
        return ("L" if label == "Left" else "R"), "model"
    dist = {s: (pose[i][0] - wrist[0]) ** 2 + (pose[i][1] - wrist[1]) ** 2 for s, i in WRIST.items()}
    return min(dist, key=lambda s: dist[s]), "pose"


def face_box(pose: list[list[float]]) -> list[float] | None:
    pts = [pose[i] for i in FACE if pose[i][2] > 0.5]
    if len(pts) < 3:
        return None
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    # Landmarks hug the eyes and mouth; a head is about twice that, centred on them.
    return [round(min(xs) - w / 2, 4), round(min(ys) - h, 4), round(w * 2, 4), round(h * 3, 4)]


def handle(paths: dict[str, str], job: dict[str, Any]) -> dict[str, Any]:
    import mediapipe as mp

    hand, pose_model = landmarkers(paths)
    out: list[dict[str, Any]] = []
    size = (0, 0)
    for t_ms, rgb in frames(job["clipPath"], job["fps"], job["longEdge"]):
        size = (rgb.shape[1], rgb.shape[0])
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
        p = pose_model.detect_for_video(image, t_ms)
        pose = ([[round(l.x, 4), round(l.y, 4), round(l.visibility or 0, 3)] for l in p.pose_landmarks[0]]
                if p.pose_landmarks else None)
        h = hand.detect_for_video(image, t_ms)
        hands = []
        for points, handed in zip(h.hand_landmarks, h.handedness):
            pts = [[round(l.x, 4), round(l.y, 4)] for l in points]
            side, side_from = side_of((pts[0][0], pts[0][1]), pose, handed[0].category_name)
            hands.append({"side": side, "sideFrom": side_from, "score": round(handed[0].score, 3), "points": pts})
        frame: dict[str, Any] = {"tMs": t_ms, "status": "measured" if hands else "unresolved", "hands": hands}
        if not hands:
            frame["reason"] = "no hand found"
        if pose is not None:
            frame["pose"] = pose
            box = face_box(pose)
            if box is not None:
                frame["face"] = box
        out.append(frame)
    hand.close()
    pose_model.close()

    measured = sum(1 for f in out if f["status"] == "measured")
    with open(job["outPath"], "w") as fh:
        json.dump({"fps": job["fps"], "width": size[0], "height": size[1], "frames": out}, fh, separators=(",", ":"))
    log(f"{job['unitId']}: {measured}/{len(out)} frames with a hand")
    return {"frames": len(out), "measured": measured, "width": size[0], "height": size[1], "peakMemoryGB": peak_gb()}


if __name__ == "__main__":
    sys.exit(serve(load, handle))
