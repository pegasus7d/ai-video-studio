"""One picture -> metric depth, a coloured point cloud and a textured mesh with MapAnything (Apache-2.0 checkpoint) on MPS.

  sidecars/.venv-mapanything/bin/python depth.py in.png out_dir
"""
import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(os.environ.get("AVS_ROOT", Path.home() / "Lab/ai-video-studio"))
WEIGHTS = ROOT / "models/map-anything"
# torch.hub fetches DINOv2's model code (not its weights) here on the first run.
os.environ.setdefault("TORCH_HOME", str(WEIGHTS / "torch"))
os.environ.setdefault("HF_HUB_OFFLINE", "1")

import numpy as np  # noqa: E402
import torch  # noqa: E402
import trimesh  # noqa: E402
from mapanything.models import MapAnything  # noqa: E402
from mapanything.utils.image import load_images  # noqa: E402
from PIL import Image  # noqa: E402

t0 = time.monotonic()


def say(msg):
    print(f"[{time.monotonic() - t0:7.1f}s] {msg}", flush=True)


def main(image, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    model = MapAnything.from_pretrained(str(WEIGHTS)).to(device).eval()
    say(f"model loaded on {device}")
    pred = model.infer(load_images([image]), minibatch_size=1, apply_mask=False, mask_edges=False)[0]
    depth = pred["depth_z"][0].squeeze(-1).float().cpu().numpy()
    K = pred["intrinsics"][0].float().cpu().numpy()
    seen = pred["mask"][0].squeeze(-1).cpu().numpy().astype(bool) if "mask" in pred else np.ones_like(depth, bool)
    rgb = (pred["img_no_norm"][0].float().cpu().numpy() * 255).clip(0, 255).astype(np.uint8)
    h, w = depth.shape
    say(f"depth {w}x{h}: metres at 5/50/95% = {np.percentile(depth[seen], [5, 50, 95]).round(2).tolist()}, "
        f"{seen.mean():.0%} of pixels kept, finite {np.isfinite(depth).all()}")

    # Sky has no depth of its own: hang it behind the farthest thing that has.
    far = float(np.percentile(depth[seen], 99)) * 1.5
    z = np.where(seen, depth, far).clip(0.05, far)
    u, v = np.meshgrid(np.arange(w), np.arange(h))
    # glTF axes: x right, y up, the camera looks down -z.
    pts = np.stack([(u - K[0, 2]) / K[0, 0] * z, -(v - K[1, 2]) / K[1, 1] * z, -z], -1).reshape(-1, 3)
    near = (1 / z - 1 / z.max()) / (1 / z.min() - 1 / z.max())
    Image.fromarray((near * 255).astype(np.uint8)).save(out / "depth.png")
    trimesh.PointCloud(pts[seen.ravel()], rgb.reshape(-1, 3)[seen.ravel()]).export(out / "points.ply")

    # No cuts at depth edges: a stretched wall hides the hole a moving camera would open.
    a = (v * w + u)[:-1, :-1].ravel()
    faces = np.concatenate([np.stack([a, a + w, a + 1], 1), np.stack([a + 1, a + w, a + w + 1], 1)])
    # The model saw a centre crop; the texture is that crop of the full-size picture.
    full = Image.open(image).convert("RGB")
    s = max(w / full.width, h / full.height)
    cw, ch = w / s, h / s
    x0, y0 = (full.width - cw) / 2, (full.height - ch) / 2
    texture = full.crop(tuple(round(n) for n in (x0, y0, x0 + cw, y0 + ch)))
    uv = np.stack([(u.ravel() + 0.5) / w, 1 - (v.ravel() + 0.5) / h], 1)
    material = trimesh.visual.material.PBRMaterial(baseColorTexture=texture, metallicFactor=0, roughnessFactor=1)
    trimesh.Trimesh(pts, faces, visual=trimesh.visual.TextureVisuals(uv=uv, material=material), process=False).export(out / "scene.glb")
    (out / "camera.json").write_text(json.dumps({
        "width": w, "height": h, "fx": float(K[0, 0]), "fy": float(K[1, 1]),
        "cx": float(K[0, 2]), "cy": float(K[1, 2]),
        "medianDepth": float(np.median(depth[seen])), "far": far}))
    say(f"wrote {out}")


if __name__ == "__main__":
    main(*sys.argv[1:])
