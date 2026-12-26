"""Apple SHARP against MapAnything: the same picture, the same camera paths.

  sidecars/.venv/bin/python scripts/experiments/sharp/run.py predict
  sidecars/.venv/bin/python scripts/experiments/sharp/run.py push|truck|pan|orbit <metres or degrees> [matched]
  sidecars/.venv/bin/python scripts/experiments/sharp/run.py sheets        # a contact sheet per move, the damage, two videos

SHARP's weights are research-only (sidecars/NOTICE.md): never for paid use.
The heavy steps take the shared lock themselves and append seconds and peak GB to numbers.jsonl in $SHARP_OUT.
"""
import importlib.util
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
EVIDENCE = Path.home() / "Lab/refs/evidence"
OUT = Path(os.environ.get("SHARP_OUT", EVIDENCE / "sharp-2026-12-26"))
BEFORE = EVIDENCE / "tools3d-2026-12-26"
os.environ["VACE_OUT"] = str(OUT)
# vace-proof's run.py: the lock, the timer, the log. Loaded by path, as tools3d/run.py does.
spec = importlib.util.spec_from_file_location("vace_proof", HERE.parent / "vace-proof/run.py")
vace = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vace)

BIN = ROOT / "sidecars/.venv-sharp/bin"
PICTURE = EVIDENCE / "image-ab-2026-12-26/flux/09.png"
# MapAnything's clip of the same move, by its folder there.
MOVES = {"push-1.5": "push", "push-3": "push-3", "pan-5": "pan-5", "pan-10": "pan-10", "pan-20": "pan-20", "truck-1": "truck-1", "orbit-10": "orbit-10"}
TRAVELS = ("push-1.5", "push-3", "truck-1", "orbit-10")


def damage(folder):
    """Worst hole % and worst red % over the five marked frames. Red is stretched mesh for MapAnything, thin cover for SHARP."""
    marks = [np.asarray(Image.open(m).convert("RGB")) > 127 for m in sorted(folder.glob("mark*.png"))]
    return [round(100 * max(float((m[..., 0] & (m[..., 2] == blue)).mean()) for m in marks), 1) for blue in (True, False)]


def sheets():
    font = ImageFont.load_default(26)
    for clip, theirs in MOVES.items():
        rows = {"MapAnything": BEFORE / theirs, "SHARP": OUT / clip}
        if clip in TRAVELS:
            rows["SHARP, path x1.7"] = OUT / f"{clip}-matched"
        page = Image.new("RGB", (5 * 484, len(rows) * 886))
        for y, (name, folder) in enumerate(rows.items()):
            hole, red = damage(folder)
            print(clip, name, "hole", hole, "stretched" if name == "MapAnything" else "thin", red)
            ImageDraw.Draw(page).text((8, y * 886 + 4), f"{name}   {clip}   worst hole {hole}%", fill="white", font=font)
            for x, frame in enumerate((1, 19, 36, 54, 72)):
                page.paste(Image.open(folder / f"f{frame:04d}.png").convert("RGB"), (x * 484, y * 886 + 38))
        page.save(OUT / f"sheet-{clip}.png")
    (OUT / "raw").mkdir(exist_ok=True)
    for clip, ours in (("push-3", "push-3"), ("push-3", "push-3-matched"), ("pan-20", "pan-20")):
        vace.shot_ab.ffmpeg("-i", BEFORE / f"street-{clip}.mp4", "-i", OUT / f"street-{ours}.mp4", "-i", vace.label("MapAnything", 480), "-i", vace.label("SHARP, path x1.7" if "matched" in ours else "SHARP", 480),
                            "-filter_complex", "[0:v][2:v]overlay=0:0[a];[1:v][3:v]overlay=0:0[b];[a][b]hstack[v]", "-map", "[v]",
                            "-c:v", "libx264", "-crf", 16, "-pix_fmt", "yuv420p", OUT / f"side-by-side-{ours}.mp4")


def main(name, *extra):
    if name == "sheets":
        return sheets()
    (OUT / "logs").mkdir(parents=True, exist_ok=True)
    clip = "-".join([name, *extra])
    if name == "predict":
        cmd = [BIN / "python", "-I", BIN / "sharp", "predict", "-i", PICTURE, "-o", OUT / "street", "-c", ROOT / "models/sharp/sharp_2572gikvuh.pt", "--device", "mps"]
    else:
        (OUT / clip).mkdir(exist_ok=True)
        cmd = [BIN / "python", "-I", HERE / "render.py", name, OUT / "street/09.ply", OUT / clip, BEFORE / "street/camera.json", *extra]
    with vace.heavy_lock():
        seconds, peak = vace.timed(cmd, OUT / "logs" / f"{clip}.log")
    vace.record({"step": name, "args": extra, "seconds": seconds, "peakGB": peak})
    if name != "predict":
        vace.shot_ab.ffmpeg("-framerate", 24, "-i", OUT / clip / "f%04d.png", "-c:v", "libx264", "-crf", 16, "-pix_fmt", "yuv420p", OUT / f"street-{clip}.mp4")


if __name__ == "__main__":
    main(*sys.argv[1:])
