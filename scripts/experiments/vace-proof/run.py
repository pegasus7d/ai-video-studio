"""The proof shot: Blender's motion as a control video, repainted by Wan2.1 VACE 1.3B (sd.cpp).

  sidecars/.venv/bin/python scripts/experiments/vace-proof/run.py control <shot>   # Blender: depth and colour frames
  sidecars/.venv/bin/python scripts/experiments/vace-proof/run.py still <shot> [--strength 0.4]   # Z-Image, from the prompt or over arm C's frame
  sidecars/.venv/bin/python scripts/experiments/vace-proof/run.py vace <shot> <arm> [--vace-strength 0.7]
  sidecars/.venv/bin/python scripts/experiments/vace-proof/run.py sheet <shot> [clip ...]

Everything but `sheet` is heavy and takes the shared lock itself. Output goes to $VACE_OUT.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shlex
import shutil
import signal
import subprocess
import sys
import time
from contextlib import contextmanager
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent / "shot-ab"))
import run as shot_ab  # noqa: E402  (sys.path[0] is shot-ab now, so this is its run.py)

STUDIO = Path.home() / "Lab/ai-video-studio"
OUT = Path(os.environ.get("VACE_OUT", Path.home() / "Lab/refs/evidence/vace-proof-2026-12-26"))
LOCK = Path.home() / "Lab/avs-wt/.heavy-lock"
SD = STUDIO / "vendor/stable-diffusion.cpp/build/bin/sd-cli"
VACE = STUDIO / "models/wan2.1-vace-1.3b-gguf"
T5 = STUDIO / "models/wan2.2-ti2v-5b-gguf/umt5/umt5-xxl-encoder-Q4_K_M.gguf"
SPEC = json.loads((HERE / "shots.json").read_text())
W, H, FPS, FRAMES = 480, 832, 16, 33
QUICK = ""   # "-quick" with --quick: the first 17 frames at 8 steps, to judge the look early


@contextmanager
def heavy_lock():
    while True:
        try:
            LOCK.mkdir()
            break
        except FileExistsError:
            time.sleep(15)
    for s in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(s, lambda n, _: sys.exit(128 + n))
    try:
        yield
    finally:
        LOCK.rmdir()


def timed(cmd: list[object], log: Path, env: dict | None = None, stdin: str | None = None) -> tuple[float, float]:
    """Seconds and peak GB of one command; its output goes to the log, its text to commands.sh."""
    line = shlex.join(map(str, cmd))
    with open(OUT / "commands.sh", "a", encoding="utf-8") as f:
        f.write(f"# {log.stem}\n{line}\n\n")
    t0 = time.monotonic()
    with open(log, "w", encoding="utf-8") as f:
        code = subprocess.run(["/usr/bin/time", "-l", *map(str, cmd)], stdout=f, stderr=subprocess.STDOUT, text=True,
                              input=stdin, env={**os.environ, **(env or {})}).returncode
    took, text = time.monotonic() - t0, log.read_text(errors="replace")
    if code:
        raise SystemExit(f"exit {code}, see {log}:\n{text[-3000:]}")
    return round(took, 1), round(int(re.search(r"(\d+)\s+peak memory footprint", text)[1]) / 1e9, 2)


def record(row: dict) -> None:
    print(json.dumps(row), flush=True)
    with open(OUT / "numbers.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(row) + "\n")


def clip(frames: Path, out: Path) -> None:
    shot_ab.ffmpeg("-framerate", FPS, "-i", frames, "-c:v", "libx264", "-crf", 12, "-pix_fmt", "yuv420p", out)


def control(shot: str) -> None:
    base = shot_ab.job("C", shot)
    first = SPEC["shots"][shot]["from"]
    # Real time: 16 moments a second out of the 30 fps shot, so the motion keeps its speed.
    times = [(first + i / FPS) * shot_ab.FPS for i in range(FRAMES)]
    assert times[-1] <= base["frames"], f"{shot} ends before the clip does"
    for kind in ("colour", "depth"):
        work = OUT / "control" / f"{shot}-{kind}"
        shutil.rmtree(work, ignore_errors=True)
        work.mkdir(parents=True)
        job = OUT / "control" / f"{shot}-{kind}.json"
        job.write_text(json.dumps({**base, "outDir": str(work), "percent": 100, "size": [W, H], "times": times, "depth": kind == "depth"}))
        with heavy_lock():
            took, peak = timed([shot_ab.BLENDER, "-b", "--factory-startup", "--disable-autoexec", "--python-exit-code", 1,
                                "--python", HERE.parent / "shot-ab/scene.py", "--", job], OUT / "logs" / f"{shot}-{kind}.log")
        clip(work / "%04d.png", OUT / f"{shot}-control-{kind}.mp4")
        record({"step": "control", "shot": shot, "kind": kind, "frames": FRAMES, "seconds": took, "peakGB": peak})


def still(shot: str, strength: float | None) -> None:
    """Z-Image Turbo with the settings the studio's hybrid profile uses."""
    name = f"{shot}-still" + (f"-over{strength}" if strength else "")
    job = {"unitId": name, "seed": SPEC["seed"], "steps": 5, "width": W * 3 // 2, "height": H * 3 // 2,
           "prompt": SPEC["shots"][shot]["still"], "outPath": str(OUT / f"{name}.png")}
    if strength:
        job.update(referencePath=str(OUT / "control" / f"{shot}-colour/0000.png"), imageStrength=strength)
    with heavy_lock():
        took, peak = timed([ROOT / "sidecars/.venv/bin/python", ROOT / "sidecars/mlx_image.py"], OUT / "logs" / f"{name}.log",
                           {"AVS_IMAGE_VARIANT": "z_image_turbo", "AVS_IMAGE_MODEL_PATH": "mflux-community/z-image-turbo-mflux-q4"}, json.dumps(job) + "\n")
    if not Path(job["outPath"]).exists():
        raise SystemExit(f"no still, see {OUT}/logs/{name}.log")
    record({"step": "still", "shot": shot, "name": name, "seconds": took, "peakGB": peak})


def vace(shot: str, arm: str, strength: float) -> None:
    a = SPEC["arms"][arm]
    name = f"{shot}-vace-{arm}" + ("" if strength == 1 else f"-s{strength}") + QUICK + os.environ.get("VACE_TAG", "")
    # experiment knobs: VACE_LORA=<file stem in VACE/loras> (few-step distill), VACE_STEPS, VACE_CFG
    lora = os.environ.get("VACE_LORA")
    extra = ["--lora-model-dir", VACE / "loras"] if lora else []
    raw = OUT / "raw" / f"{name}.avi"
    reference = ["-i", OUT / f"{shot}-reference.png"] if a["reference"] else []
    cmd = [SD, "-M", "vid_gen", "--diffusion-model", VACE / "wan2.1_vace_1.3B_fp16.safetensors", "--tae", VACE / "taew2_1.safetensors", "--t5xxl", T5,
           "-p", SPEC["shots"][shot]["motion"] + (f" <lora:{lora}:1>" if lora else ""), *extra, "-n", SPEC["negative"], *reference,
           "--control-video", OUT / "control" / f"{shot}-{a['control']}", "--vace-strength", strength,
           "--cfg-scale", float(os.environ.get("VACE_CFG", 6)), "--sampling-method", "euler", "--steps", int(os.environ.get("VACE_STEPS", SPEC["steps"])), "-W", int(os.environ.get("VACE_W", W)), "-H", int(os.environ.get("VACE_H", H)), "--video-frames", FRAMES, "--fps", FPS,
           "--seed", SPEC["seed"], "-v", "-o", raw]
    with heavy_lock():
        took, peak = timed(cmd, OUT / "logs" / f"{name}.log")
    shot_ab.ffmpeg("-i", raw, "-c:v", "libx264", "-crf", 12, "-pix_fmt", "yuv420p", OUT / f"{name}.mp4")
    record({"step": "vace", "shot": shot, "arm": arm, "strength": strength, "frames": FRAMES, "steps": SPEC["steps"], "seconds": took, "peakGB": peak})


def label(text: str, width: int) -> Path:
    path = OUT / "raw" / f"label-{re.sub(r'[^a-z0-9.]+', '-', text.lower())}.png"
    img = Image.new("RGBA", (width, 64), (0, 0, 0, 190))
    ImageDraw.Draw(img).text((width / 2, 32), text, font=ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 28), fill="white", anchor="mm")
    img.save(path)
    return path


def sheet(shot: str, clips: list[str]) -> None:
    """Arm C, the reference still and every clip: side by side, one strip each, and each one at 1080x1920 for viewing."""
    clips = clips or [f"{shot}-vace-{a}{QUICK}" for a in SPEC["arms"] if (OUT / f"{shot}-vace-{a}{QUICK}.mp4").exists()]
    titles = {f"{shot}-vace-{a}{QUICK}": v["label"] + QUICK.replace("-", ", ") for a, v in SPEC["arms"].items()}
    parts = [(OUT / f"{shot}-control-colour.mp4", "C  Blender"), (OUT / f"{shot}-reference.png", "reference still")]
    parts += [(OUT / f"{c}.mp4", titles.get(c, c.removeprefix(f"{shot}-vace-"))) for c in clips]
    n, inputs, graph = len(parts), [], ""
    for i, (path, text) in enumerate(parts):
        # A still lasts as long as the clips; everything plays three times over.
        inputs += [*(["-loop", 1, "-framerate", FPS] if path.suffix == ".png" else []), "-t", FRAMES / FPS, "-i", path, "-i", label(text, 540)]
        graph += f"[{2 * i}:v]scale=540:936:flags=lanczos,setsar=1,fps={FPS}[v{i}];[v{i}][{2 * i + 1}:v]overlay=0:0[o{i}];"
    graph += "".join(f"[o{i}]" for i in range(n)) + f"hstack=inputs={n},loop=2:{FRAMES}:0[v]"
    shot_ab.ffmpeg(*inputs, "-filter_complex", graph, "-map", "[v]", "-c:v", "libx264", "-crf", 16, "-pix_fmt", "yuv420p", OUT / f"side-by-side-{shot}{QUICK}.mp4")
    pick = "+".join(f"eq(n\\,{k * (FRAMES - 1) // 7})" for k in range(8))
    # A row each: the colour control, the depth control, then the clips.
    rows = [OUT / f"{shot}-control-{k}.mp4" for k in ("colour", "depth")] + [OUT / f"{c}.mp4" for c in clips]
    strips = "".join(f"[{i}:v]select={pick},scale=300:520,setsar=1,tile=8x1[r{i}];" for i in range(len(rows)))
    shot_ab.ffmpeg(*(x for path in rows for x in ("-i", path)), "-filter_complex", strips + "".join(f"[r{i}]" for i in range(len(rows))) + f"vstack=inputs={len(rows)}",
                   "-frames:v", 1, OUT / f"contact-{shot}{QUICK}.png")
    for c in clips:
        shot_ab.ffmpeg("-i", OUT / f"{c}.mp4", "-vf", "scale=1108:1920:flags=lanczos,crop=1080:1920", "-c:v", "libx264", "-crf", 16, "-pix_fmt", "yuv420p", OUT / f"{c}-1080x1920.mp4")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("what", choices=["control", "still", "vace", "sheet"])
    p.add_argument("shot", choices=list(SPEC["shots"]))
    p.add_argument("rest", nargs="*")
    p.add_argument("--strength", type=float)
    p.add_argument("--vace-strength", type=float, default=1.0)
    p.add_argument("--quick", action="store_true")
    a = p.parse_args()
    if a.quick:
        FRAMES, SPEC["steps"], QUICK = 17, 8, "-quick"
    for d in ("logs", "raw"):
        (OUT / d).mkdir(parents=True, exist_ok=True)
    if a.what == "control":
        control(a.shot)
    elif a.what == "still":
        still(a.shot, a.strength)
    elif a.what == "vace":
        vace(a.shot, a.rest[0], a.vace_strength)
    else:
        sheet(a.shot, a.rest)
