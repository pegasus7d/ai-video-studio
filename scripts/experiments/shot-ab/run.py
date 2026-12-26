"""The shot test: three shots of the eagle reel, four ways.

  sidecars/.venv/bin/python scripts/experiments/shot-ab/run.py render <arm> <shot> [--only 0,40] [--percent 40]
  sidecars/.venv/bin/python scripts/experiments/shot-ab/run.py cut      # arm A, out of the finished reel
  sidecars/.venv/bin/python scripts/experiments/shot-ab/run.py sheets   # side-by-sides and contact sheets

`render` runs Blender: hold the heavy lock. Output goes to $SHOT_AB_OUT; frames to $SHOT_AB_TMP.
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

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
STUDIO = Path.home() / "Lab/ai-video-studio"
OUT = Path(os.environ.get("SHOT_AB_OUT", Path.home() / "Lab/refs/evidence/shot-ab-2026-12-26"))
TMP = Path(os.environ.get("SHOT_AB_TMP", "/tmp/shot-ab"))
BLENDER = os.environ.get("AVS_BLENDER", str(Path.home() / "Applications/Blender.app/Contents/MacOS/Blender"))
ASSETS = Path(os.environ.get("AVS_BLENDER_ASSETS", STUDIO / "models/blender"))
REEL = STUDIO / "artifacts/demo/eagle-after.mp4"
SPEC = json.loads((HERE / "shots.json").read_text())
FPS = 30


def ffmpeg(*args: object) -> None:
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *map(str, args)], check=True)


def x264(out: Path) -> list[object]:
    return ["-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", out]


def job(arm: str, shot: str) -> dict:
    """Defaults, then the shot, then the arm's own changes to it."""
    s = SPEC["shots"][shot]
    j = {**SPEC["defaults"], **{k: v for k, v in s.items() if k not in "BCD"}}
    j.update(s["C"] if arm == "D" else {})
    j.update(s[arm])
    j["asset"] = str(ASSETS / SPEC["asset"])
    j["plate"] = str(OUT / "plates" / f"{shot}.png") if arm != "D" else str(STUDIO / "artifacts/eagle-final/image/hybrid-photo-or-generate" / j["photo"])
    j["frames"] = round((s["end"] - s["start"]) * FPS)
    return j


def render(arm: str, shot: str, only: list[int] | None, percent: int) -> None:
    j = job(arm, shot)
    work = TMP / f"{arm}-{shot}{'-look' if only else ''}"
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    if j.get("wall"):
        mask = Image.new("L", (720, 1280), 0)
        for poly in j["wall"]:
            ImageDraw.Draw(mask).polygon([(x * 720, y * 1280) for x, y in poly], fill=255)
        mask.save(work / "mask.png")
        j["mask"] = str(work / "mask.png")
    j.update(outDir=str(work), percent=percent, only=only)
    (work / "job.json").write_text(json.dumps(j))
    t0 = time.monotonic()
    r = subprocess.run(["/usr/bin/time", "-l", BLENDER, "-b", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1",
                        "--python", str(HERE / "scene.py"), "--", str(work / "job.json")], capture_output=True, text=True)
    took = time.monotonic() - t0
    want = len(only or range(j["frames"]))
    made = len(list(work.glob("[0-9]*.png")))
    if r.returncode or made != want:
        raise SystemExit(f"Blender exited {r.returncode} with {made} of {want}:\n{r.stdout[-1500:]}\n{r.stderr[-2500:]}")
    peak = int(re.search(r"(\d+)\s+peak memory footprint", r.stderr)[1]) / 1e9
    row = {"arm": arm, "shot": shot, "frames": made, "seconds": round(took, 1), "msPerFrame": round(took / made * 1000), "peakGB": round(peak, 2)}
    print(json.dumps(row), flush=True)
    if only:
        return
    s = SPEC["shots"][shot]
    ffmpeg("-framerate", FPS, "-i", work / "%04d.png", "-ss", s["start"], "-t", made / FPS, "-i", REEL, "-map", "0:v", "-map", "1:a",
           "-vf", j.get("finish", "null"), *x264(OUT / f"{arm}-{shot}.mp4"))
    with open(OUT / "numbers.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(row) + "\n")


def cut() -> None:
    for name, s in SPEC["shots"].items():
        ffmpeg("-ss", s["start"], "-t", round((s["end"] - s["start"]) * FPS) / FPS, "-i", REEL, *x264(OUT / f"A-{name}.mp4"))


def label(text: str, width: int) -> Path:
    path = TMP / f"label-{text[0]}.png"
    img = Image.new("RGBA", (width, 64), (0, 0, 0, 190))
    ImageDraw.Draw(img).text((width / 2, 32), text, font=ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 28), fill="white", anchor="mm")
    img.save(path)
    return path


def sheets() -> None:
    TMP.mkdir(parents=True, exist_ok=True)
    arms = [a for a in SPEC["arms"] if (OUT / f"{a}-soar.mp4").exists()]
    w, h = 540, 960
    for shot in SPEC["shots"]:
        inputs, graph = [], ""
        for i, a in enumerate(arms):
            inputs += ["-i", OUT / f"{a}-{shot}.mp4", "-i", label(f"{a}  {SPEC['arms'][a]}", w)]
            graph += f"[{2 * i}:v]scale={w}:{h}[v{i}];[v{i}][{2 * i + 1}:v]overlay=0:0[o{i}];"
        graph += "".join(f"[o{i}]" for i in range(len(arms))) + f"hstack=inputs={len(arms)}[v]"
        ffmpeg(*inputs, "-filter_complex", graph, "-map", "[v]", "-map", "0:a", *x264(OUT / f"side-by-side-{shot}.mp4"))
    for a in arms:
        # Six moments of each shot, a row a shot.
        rows = []
        for shot, s in SPEC["shots"].items():
            n = round((s["end"] - s["start"]) * FPS)
            pick = "+".join(f"eq(n\\,{round(k * (n - 1) / 5)})" for k in range(6))
            rows.append(TMP / f"sheet-{a}-{shot}.png")
            ffmpeg("-i", OUT / f"{a}-{shot}.mp4", "-vf", f"select={pick},scale=270:480,tile=6x1", "-frames:v", 1, rows[-1])
        ffmpeg(*(x for r in rows for x in ("-i", r)), "-filter_complex", f"vstack=inputs={len(rows)}", OUT / f"contact-{a}.png")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("what", choices=["render", "cut", "sheets"])
    p.add_argument("arm", nargs="?")
    p.add_argument("shot", nargs="?")
    p.add_argument("--only", default="")
    p.add_argument("--percent", type=int, default=100)
    a = p.parse_args()
    if a.what == "render":
        render(a.arm, a.shot, [int(x) for x in a.only.split(",")] if a.only else None, a.percent)
    else:
        {"cut": cut, "sheets": sheets}[a.what]()
