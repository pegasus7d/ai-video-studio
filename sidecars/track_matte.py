"""A person matte from a clip (plan 07 §4.7, `matte` stage). Two models, one output shape.

- `selfie`: MediaPipe selfie segmenter, frame by frame. Coarse edges, no memory.
  Weights: litert-community/MediaPipe-ImageSegmenter-Selfie-Square (Apache-2.0).
- `sam2-tiny`: SAM 2.1 tiny, prompted ONCE from the body pose on the first frame a
  person is held for three sampled frames, then propagated through the clip both ways.
  Code and weights: facebook/sam2.1-hiera-tiny (Apache-2.0).

Never RobustVideoMatting (GPL-3.0) or MatAnyone (non-commercial).

Jobs: {unitId, clipPath, outPath, fps, longEdge, ffmpeg}
The mask is an 8-bit grey FFV1 video (lossless, so a score reads what was produced).
Result: {frames, measured, width, height, coverage[], peakMemoryGB}. A frame is
`measured` when the mask covers anything; `unresolved` frames are where no person was.
"""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _proto import log, serve  # noqa: E402
from _track import frames, peak_gb  # noqa: E402

MODEL = os.environ.get("AVS_MATTE_MODEL", "selfie")
SELFIE = ("litert-community/MediaPipe-ImageSegmenter-Selfie-Square", "selfie_segmenter.tflite")
POSE = ("litert-community/MediaPipe-PoseLandmarker-Lite", "pose_landmarker_lite.task")
SAM2 = "facebook/sam2.1-hiera-tiny"
# Nose, shoulders, hips: points that are inside a person in almost any pose.
PROMPT = (0, 11, 12, 23, 24)
# A pose must hold this many sampled frames to prompt SAM: the pose model once fired on
# one frame of a test pattern (visibility 0.9), and SAM spread that to the whole clip.
STEADY = 3


def load() -> Any:
    from huggingface_hub import hf_hub_download

    if MODEL == "selfie":
        log("loading MediaPipe selfie segmenter")
        return {"selfie": hf_hub_download(*SELFIE)}
    if MODEL == "sam2-tiny":
        import torch
        from sam2.build_sam import build_sam2_video_predictor_hf

        device = "mps" if torch.backends.mps.is_available() else "cpu"
        log(f"loading {SAM2} on {device}")
        return {"sam2": build_sam2_video_predictor_hf(SAM2, device=device), "pose": hf_hub_download(*POSE)}
    raise ValueError(f"unknown AVS_MATTE_MODEL {MODEL}")


def selfie_masks(model: dict[str, Any], job: dict[str, Any]) -> list[Any]:
    import mediapipe as mp
    import numpy as np
    from mediapipe.tasks.python import BaseOptions, vision

    seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
        base_options=BaseOptions(model_asset_path=model["selfie"]), output_confidence_masks=True))
    masks = []
    for _, rgb in frames(job["clipPath"], job["fps"], job["longEdge"]):
        conf = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)).confidence_masks[0].numpy_view().squeeze()
        masks.append((np.clip(conf, 0, 1) * 255).astype(np.uint8))
    seg.close()
    return masks


def steady_prompt(poses: list[Any], run: int = STEADY) -> tuple[int, Any] | None:
    """The first frame of a pose held for `run` sampled frames, with its points; else None."""
    held = 0
    for i, pts in enumerate(poses):
        held = held + 1 if pts else 0
        if held == run:
            return (i - run + 1, poses[i - run + 1])
    return None


def sam2_masks(model: dict[str, Any], job: dict[str, Any]) -> list[Any]:
    import cv2
    import mediapipe as mp
    import numpy as np
    import torch
    from mediapipe.tasks.python import BaseOptions, vision

    pose = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=model["pose"]), running_mode=vision.RunningMode.IMAGE))
    with tempfile.TemporaryDirectory() as tmp:
        poses: list[list[list[float]] | None] = []
        h, w = 0, 0
        for _, rgb in frames(job["clipPath"], job["fps"], job["longEdge"]):
            h, w = rgb.shape[:2]
            cv2.imwrite(os.path.join(tmp, f"{len(poses):05d}.jpg"), cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
            found = pose.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)).pose_landmarks
            pts = [[found[0][i].x * w, found[0][i].y * h] for i in PROMPT if (found[0][i].visibility or 0) > 0.5] if found else []
            poses.append(pts or None)
        pose.close()
        masks = [np.zeros((h, w), np.uint8) for _ in poses]
        steady = steady_prompt(poses)
        if steady is None:
            return masks
        prompt = (steady[0], np.array(steady[1], dtype=np.float32))
        predictor = model["sam2"]
        with torch.inference_mode():
            state = predictor.init_state(video_path=tmp, offload_video_to_cpu=True)
            predictor.add_new_points_or_box(state, frame_idx=prompt[0], obj_id=1, points=prompt[1],
                                            labels=np.ones(len(prompt[1]), dtype=np.int32))
            for reverse in (False, True):
                for idx, _, logits in predictor.propagate_in_video(state, reverse=reverse):
                    masks[idx] = ((logits[0, 0] > 0).cpu().numpy() * 255).astype(np.uint8)
            predictor.reset_state(state)
    return masks


def handle(model: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
    masks = selfie_masks(model, job) if MODEL == "selfie" else sam2_masks(model, job)
    if not masks:
        raise RuntimeError("no frames decoded")
    h, w = masks[0].shape
    enc = subprocess.run(
        [job["ffmpeg"], "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{w}x{h}",
         "-r", str(job["fps"]), "-i", "-", "-c:v", "ffv1", "-pix_fmt", "gray", job["outPath"]],
        input=b"".join(m.tobytes() for m in masks), capture_output=True)
    if enc.returncode != 0:
        raise RuntimeError(f"ffmpeg: {enc.stderr.decode()[-500:]}")
    coverage = [round(float((m > 127).mean()), 4) for m in masks]
    measured = sum(1 for c in coverage if c > 0)
    log(f"{job['unitId']}: {measured}/{len(masks)} frames with a person")
    return {"frames": len(masks), "measured": measured, "width": w, "height": h,
            "coverage": coverage, "peakMemoryGB": peak_gb()}


if __name__ == "__main__":
    sys.exit(serve(load, handle))
