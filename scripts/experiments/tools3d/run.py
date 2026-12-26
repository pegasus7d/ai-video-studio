"""The two 3D tools, proven once each: picture -> eagle .glb, and picture -> depth -> camera push-in.

  sidecars/.venv/bin/python scripts/experiments/tools3d/run.py eagle|wide|shape|paint|views
  sidecars/.venv/bin/python scripts/experiments/tools3d/run.py depth [street|wide]
  sidecars/.venv/bin/python scripts/experiments/tools3d/run.py push|truck|pan|orbit <metres or degrees> [wide] [fit]
  sidecars/.venv/bin/python scripts/experiments/tools3d/run.py sheet <out.png> <clip> ...

Each step takes the shared lock itself and appends its seconds and peak GB to numbers.jsonl in $TOOLS3D_OUT.
"""
import importlib.util
import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
OUT = Path(os.environ.get("TOOLS3D_OUT", Path.home() / "Lab/refs/evidence/tools3d-2026-12-26"))
os.environ["VACE_OUT"] = str(OUT)
# vace-proof's run.py: the lock, the timer, the log. Loaded by path, because it imports another run.py itself.
spec = importlib.util.spec_from_file_location("vace_proof", HERE.parent / "vace-proof/run.py")
vace = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vace)

ROOT = HERE.parents[2]
PY = vace.STUDIO / "sidecars"
BLENDER = [Path.home() / "Applications/Blender.app/Contents/MacOS/Blender", "-b", "--factory-startup",
           "--disable-autoexec", "--python-exit-code", "1", "--python", HERE / "blender.py", "--"]
PICTURES = {
    "street": Path.home() / "Lab/refs/evidence/image-ab-2026-12-26/flux/09.png",
    "wide": OUT / "wide-input.png",
}
EAGLE = {
    "unitId": "eagle", "outPath": str(OUT / "eagle-input.png"), "width": 1024, "height": 1024, "seed": 7, "steps": 4,
    "prompt": "Studio photograph of one bald eagle standing, full body seen exactly from the side, facing right, "
              "wings folded against the body, tail and both yellow feet fully visible, sharp feather detail, "
              "soft even light, plain pure white background, no shadow, nothing else in the picture",
}


def blender(*args):
    return [*BLENDER, *args]


# The street's own prompt and seed (image-ab-prompts.json, row 9), drawn 16:9.
WIDE = {
    "unitId": "wide", "outPath": str(PICTURES["wide"]), "width": 1536, "height": 864, "seed": 109, "steps": 4,
    "prompt": "An old harbour street at night in the rain, small shops with lit windows. Wide-angle view down the middle of the "
              "street, shopfronts on both sides. cinematic still, muted colour grade, natural light",
}
MOVES = ("push", "truck", "pan", "orbit")


def step(name, extra):
    d = OUT / "-".join([name, *extra] if name in MOVES else [name])
    if name in ("views", *MOVES):
        d.mkdir(exist_ok=True)
    if name in MOVES:
        scene = OUT / ("wide" if "wide" in extra else "street")
        return blender(name, scene / "scene.glb", d, scene / "camera.json", *extra), None
    scene = extra[0] if extra else "street"
    return {
        "eagle": lambda: ([PY / ".venv/bin/python", ROOT / "sidecars/mlx_image.py"], json.dumps(EAGLE) + "\n"),
        "wide": lambda: ([PY / ".venv/bin/python", ROOT / "sidecars/mlx_image.py"], json.dumps(WIDE) + "\n"),
        "shape": lambda: ([PY / ".venv-hy3d/bin/python", HERE / "hy3d.py", "shape", EAGLE["outPath"], OUT / "eagle.glb", *extra], None),
        "paint": lambda: ([PY / ".venv-hy3d/bin/python", HERE / "hy3d.py", "paint", OUT / "eagle.glb", EAGLE["outPath"], OUT], None),
        "views": lambda: (blender("views", extra[0] if extra else OUT / "eagle_textured.glb", d), None),
        "depth": lambda: ([PY / ".venv-mapanything/bin/python", HERE / "depth.py", PICTURES[scene], OUT / scene], None),
    }[name]()


def damage(clip):
    """Percent of the picture that is hole and stretched surface, at each marked frame."""
    rows = {}
    for mark in sorted((OUT / clip).glob("mark*.png")):
        px = np.asarray(Image.open(mark).convert("RGB")) > 127
        hole, red = px[..., 0] & px[..., 2], px[..., 0] & ~px[..., 2]
        rows[mark.stem[4:]] = (round(100 * float(hole.mean()), 1), round(100 * float(red.mean()), 1))
    return rows


def sheet(to, *clips):
    """Each clip's start, quarter, middle, three-quarter and end; holes magenta, stretched surface tinted red."""
    font = ImageFont.load_default(18)
    cells = []
    for clip in clips:
        rows = damage(clip)
        print(clip, "hole%, stretched%:", rows)
        for frame, (hole, red) in rows.items():
            pic = Image.open(OUT / clip / f"f{frame}.png").convert("RGB")
            mark = Image.open(OUT / clip / f"mark{frame}.png").convert("RGB")
            pic = Image.composite(Image.blend(pic, mark, 0.6), pic, mark.getchannel("R")).resize((288, 508))
            cell = Image.new("RGB", (288, 536), "black")
            cell.paste(pic, (0, 28))
            ImageDraw.Draw(cell).text((6, 4), f"{clip}  hole {hole}  str {red}", fill="white", font=font)
            cells.append(cell)
    out = Image.new("RGB", (5 * 292, 540 * len(clips)))
    for i, cell in enumerate(cells):
        out.paste(cell, (i % 5 * 292, i // 5 * 540))
    out.save(OUT / to)


def main(name, *extra):
    if name == "sheet":
        return sheet(*extra)
    (OUT / "logs").mkdir(parents=True, exist_ok=True)
    cmd, stdin = step(name, extra)
    with vace.heavy_lock():
        seconds, peak = vace.timed(cmd, OUT / "logs" / f"{name}.log", stdin=stdin)
    vace.record({"step": name, "args": extra, "seconds": seconds, "peakGB": peak})
    if name == "views":
        vace.shot_ab.ffmpeg("-i", OUT / "views/view%d.png", "-vf", "tile=4x1", "-frames:v", 1, OUT / "eagle-views.png")
    if name in MOVES:
        clip = "-".join([name, *extra])
        vace.shot_ab.ffmpeg("-framerate", 24, "-i", OUT / clip / "f%04d.png", "-vf", "setsar=1", "-c:v", "libx264", "-crf", 16, "-pix_fmt", "yuv420p", OUT / f"street-{clip}.mp4")


if __name__ == "__main__":
    main(*sys.argv[1:])
