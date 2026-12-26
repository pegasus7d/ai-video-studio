"""Whole shots in 3D as the motion and layout of a repaint (models/blender/world.yaml, sidecars/blender_world.py).

  sidecars/.venv/bin/python scripts/experiments/real-world/run.py look <shot> --only 0,20 [--set '{"lens":50}']   # stills, 12 samples
  sidecars/.venv/bin/python scripts/experiments/real-world/run.py base <shot>     # every frame, colour and depth
  sidecars/.venv/bin/python scripts/experiments/real-world/run.py sheets          # beside arm C, and the contact sheet

Output goes to $REAL_OUT, frames to $REAL_TMP.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import time
from pathlib import Path

import yaml
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = Path(os.environ.get("REAL_OUT", Path.home() / "Lab/refs/evidence/real-world-2026-12-26"))
TMP = Path(os.environ.get("REAL_TMP", "/tmp/real-world"))
ARM_C = Path.home() / "Lab/refs/evidence/shot-ab-2026-12-26"
BLENDER = os.environ.get("AVS_BLENDER", str(Path.home() / "Applications/Blender.app/Contents/MacOS/Blender"))
ASSETS = Path(os.environ.get("AVS_BLENDER_ASSETS", Path.home() / "Lab/ai-video-studio/models/blender"))
KIT = yaml.safe_load((ROOT / "models/blender/world.yaml").read_text())
LIBRARY = yaml.safe_load((ROOT / "models/blender/assets.yaml").read_text())["scans"]
FPS = 16   # what Wan was trained on
SMALL = {"width": 480, "height": 832, "shadowPool": "128", "textures": "CLAMP_512", "raytracing": False}


def frames(seconds: float) -> int:
    """VACE takes 4n + 1 frames."""
    return int((seconds * FPS - 1) // 4) * 4 + 1


def job(shot: str) -> dict:
    """One shot of the kit with every name looked up: what sidecars/blender_world.py reads."""
    def file(scan: str) -> str:
        path = ASSETS / LIBRARY[scan]["file"]
        if not path.exists():
            raise SystemExit(f"missing {path}: see `scans` in models/blender/assets.yaml")
        return str(path)
    s = KIT["shots"][shot]
    place, mood, subject = KIT["settings"][s["setting"]], KIT["moods"][s["mood"]], KIT["subjects"][s["subject"]]
    sky = file(mood["sky"])
    tiny = re.sub(r"_\d+k\.hdr$", "_2k.hdr", sky)
    names = {p["scan"] for p in [*place["pieces"], *place.get("scatter", [])]}
    return {**place, **s, "bird": {**subject, "file": file(subject["scan"])}, "mood": {**mood, "sky": tiny, "skySmall": tiny},
            "scans": {n: file(n) for n in names}, "fps": FPS, "frames": frames(s["seconds"])}


def blender(shot: str, j: dict, work: Path) -> dict:
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    j["outDir"] = str(work)
    (work / "job.json").write_text(json.dumps(j))
    t0 = time.monotonic()
    r = subprocess.run(["/usr/bin/time", "-l", BLENDER, "-b", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1",
                        "--python", str(ROOT / "sidecars/blender_world.py"), "--", str(work / "job.json")], capture_output=True, text=True)
    took = time.monotonic() - t0
    want, made = len(j.get("only") or range(j["frames"])) * len(j.get("looks") or [0]), len(list(work.glob("[0-9]*.png")))
    if r.returncode or made != want:
        raise SystemExit(f"Blender exited {r.returncode} with {made} of {want}:\n{r.stdout[-1800:]}\n{r.stderr[-2500:]}")
    peak = int(re.search(r"(\d+)\s+peak memory footprint", r.stderr)[1]) / 1e9
    if "only" in j:
        print(" ".join(line[6:] for line in r.stdout.splitlines() if line.startswith("PHASE")))
    row = {"shot": shot, "size": f"{j['width']}x{j['height']}", "samples": j["samples"], "frames": made, "seconds": round(took, 1), "msPerFrame": round(took / made * 1000), "peakGB": round(peak, 2)}
    print(json.dumps(row), flush=True)
    return row


def x264(out: Path) -> list[object]:
    return ["-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", out]


def ffmpeg(*args: object) -> None:
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *map(str, args)], check=True)


def look(shot: str, only: list[int], change: dict, name: str) -> None:
    j = {**job(shot), **SMALL, "samples": 12, "only": only}
    for k, v in change.items():
        j[k] = {**j[k], **v} if isinstance(v, dict) else v
    work = TMP / f"look-{shot}{name}"
    blender(shot, j, work)
    made = sorted(work.glob("[0-9]*.png"), key=lambda p: int(p.stem))
    sheet = Image.new("RGB", (j["width"] * len(made), j["height"]))
    for i, f in enumerate(made):
        sheet.paste(Image.open(f), (j["width"] * i, 0))
    sheet.save(TMP / f"look-{shot}{name}.png")


def base(shot: str) -> None:
    """The shot as a repaint wants it: 480x832 at 16 fps, colour and depth."""
    work = TMP / f"base-{shot}"
    row = blender(shot, {**job(shot), **SMALL, "samples": 8, "depth": True}, work)
    OUT.mkdir(parents=True, exist_ok=True)
    for frames_in, kind in ((work, "colour"), (work / "depth", "depth")):
        ffmpeg("-framerate", FPS, "-i", frames_in / "%04d.png", "-c:v", "libx264", "-crf", 12, "-pix_fmt", "yuv420p", OUT / f"{shot}-base-{kind}.mp4")
    with open(OUT / "numbers.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(row) + "\n")


def label(text: str) -> Path:
    path = TMP / f"label-{text[:5]}.png"
    img = Image.new("RGBA", (540, 64), (0, 0, 0, 190))
    ImageDraw.Draw(img).text((270, 32), text, font=ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 28), fill="white", anchor="mm")
    img.save(path)
    return path


def sheets() -> None:
    """Arm C, the base's colour and its depth side by side; six moments of each shot, colour over depth."""
    shots = [s for s in KIT["shots"] if (OUT / f"{s}-base-depth.mp4").exists()]
    tall = Image.new("RGB", (240 * 6, 416 * 2 * len(shots)))
    for row, shot in enumerate(shots):
        parts = [(ARM_C / f"C-{shot}.mp4", "arm C"), (OUT / f"{shot}-base-colour.mp4", "scanned world"), (OUT / f"{shot}-base-depth.mp4", "its depth")]
        graph = "".join(f"[{2 * i}:v]fps=30,scale=540:960,setsar=1[v{i}];[v{i}][{2 * i + 1}:v]overlay[o{i}];" for i in range(3))
        ffmpeg(*(x for path, text in parts for x in ("-i", path, "-i", label(text))), "-filter_complex", graph + "[o0][o1][o2]hstack=inputs=3:shortest=1[v]",
               "-map", "[v]", "-map", "0:a", "-shortest", *x264(OUT / f"side-by-side-{shot}.mp4"))
        n = frames(KIT["shots"][shot]["seconds"])
        for i in range(6):
            for down, folder in enumerate(("", "depth/")):
                shot_at = Image.open(TMP / f"base-{shot}" / f"{folder}{round(i * (n - 1) / 5):04d}.png")
                tall.paste(shot_at.convert("RGB").resize((240, 416)), (240 * i, 416 * (2 * row + down)))
    tall.save(OUT / "contact-base.png")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("what", choices=["look", "base", "sheets"])
    p.add_argument("shot", nargs="?")
    p.add_argument("--only", default="0,20")
    p.add_argument("--set", default="{}")
    p.add_argument("--name", default="")
    a = p.parse_args()
    if a.what == "look":
        look(a.shot, [int(x) for x in a.only.split(",")], json.loads(a.set), a.name)
    elif a.what == "base":
        base(a.shot)
    else:
        sheets()
