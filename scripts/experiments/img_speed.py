"""Image-speed bench (docs/experiments.md, "Can a film's images cost half?").

Drives the REAL sidecar (sidecars/mlx_image.py) with six fixed prompts and seeds, so a
number here is a number a run would see. One arm per invocation, one invocation per
hold of the heavy lock.

  python -I img_speed.py gen    <out> <arm> --scale 0.67 --steps 4 [--model REPO]
  python -I img_speed.py esrgan <out> <arm> <from-arm> --weights FILE.pth
  python -I img_speed.py sheet  <out> <base-arm> <arm>...

`<out>/<arm>/` gets 0..5.png and stats.json; `sheet` writes `<out>/sheets/<arms>.png`:
each image whole, and under it a crop at 1:1 CANVAS pixels after the bicubic scale the
renderer applies (ffmpeg's default) — the crop is where lost detail shows.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CANVAS = (1080, 1920)  # the vertical short of run_mxk9x4jd, the case that was measured
STYLE = "cinematic still, muted teal and amber grade"
# Real beat prompts from run_mxk9x4jd (rocket) and run_mxjhjcnh (aqueducts), with the
# Spider-Man profile's "rain-slick New York" style removed — it leaked into both films.
PROMPTS = [
    "A large rocket on a launchpad with flames erupting from its base, engines glowing brightly against the night sky.",
    "A mid-shot of the rocket ascending through layers of clouds, with visible shock waves forming in the sky.",
    "Control room filled with monitors showing green success lights and engineers celebrating.",
    "Men in tunics are working on an aqueduct, chiseling stones and placing them with precision across a valley.",
    "Stone masons are shaping and laying bricks in a workshop lit by natural light.",
    "Close-up of intricate pipe work within an aqueduct, showing joints and fittings, workers in tunics inspecting.",
]
TQDM_DONE = re.compile(r"(\d+)/\1 \[(\d+):(\d+)<")


def floor16(n: float) -> int:  # same rule as scaled() in mlx-flux2-klein.ts
    return max(256, int(n // 16) * 16)


def gen(a: argparse.Namespace) -> dict:
    out = os.path.join(a.out, a.arm)
    os.makedirs(out, exist_ok=True)
    w, h = floor16(CANVAS[0] * a.scale), floor16(CANVAS[1] * a.scale)
    jobs = "".join(json.dumps({
        "unitId": str(i), "prompt": f"{p} {STYLE}", "width": w, "height": h, "seed": 100 + i,
        "steps": a.steps, "outPath": os.path.join(out, f"{i}.png"),
    }) + "\n" for i, p in enumerate(PROMPTS))
    env = {**os.environ, "AVS_IMAGE_MODEL_PATH": a.model, "AVS_IMAGE_SMALL_TEXT_ENCODER": "0"}
    started = time.monotonic()
    proc = subprocess.Popen(
        [os.path.join(ROOT, "sidecars/.venv/bin/python"), "-I", os.path.join(ROOT, "sidecars/mlx_image.py")],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env)
    stdout, stderr = proc.communicate(jobs)
    events = [json.loads(l) for l in stdout.splitlines() if l.strip()]
    # tqdm's closing line per image, "[MM:SS<": denoising alone. Each image prints it twice.
    denoise = [int(m[1]) * 60 + int(m[2]) for m in TQDM_DONE.findall(stderr.replace("\r", "\n")) if m]
    denoise = denoise[::2] if len(denoise) == 2 * len(PROMPTS) else denoise
    results = [e for e in events if e.get("type") == "result"]
    bad = [e for e in events if e.get("type") == "fatal" or e.get("ok") is False]
    if bad or len(results) != len(PROMPTS):
        sys.stderr.write(stderr[-3000:])
        raise SystemExit(f"arm {a.arm} failed: {bad or len(results)}")
    secs = [e["durationMs"] / 1000 for e in results]
    stats = {
        "arm": a.arm, "model": a.model, "scale": a.scale, "steps": a.steps, "size": [w, h],
        "loadS": next(e["loadMs"] for e in events if e.get("type") == "ready") / 1000,
        "perImageS": secs, "denoiseS": denoise, "wallS": round(time.monotonic() - started, 1),
        # The first image carries warm-up (graph compile, encoder first touch); steady state is the rest.
        "steadySPerImage": round(sum(secs[1:]) / (len(secs) - 1), 1),
        "sPerStep": round(sum(denoise[1:]) / max(1, len(denoise) - 1) / a.steps, 1) if denoise else None,
        "peakGB": max(e.get("peakMemoryGB", 0) for e in results),
        "thermal": subprocess.run(["pmset", "-g", "therm"], capture_output=True, text=True).stdout.strip(),
    }
    json.dump(stats, open(os.path.join(out, "stats.json"), "w"), indent=1)
    return stats


def esrgan(a: argparse.Namespace) -> dict:
    import torch
    from PIL import Image
    from spandrel import ModelLoader
    import numpy as np

    src, out = os.path.join(a.out, a.src), os.path.join(a.out, a.arm)
    os.makedirs(out, exist_ok=True)
    started = time.monotonic()
    model = ModelLoader().load_from_file(a.weights).eval().to("mps")
    load_s = time.monotonic() - started
    secs = []
    for i in range(len(PROMPTS)):
        t0 = time.monotonic()
        img = np.asarray(Image.open(os.path.join(src, f"{i}.png")).convert("RGB"), dtype=np.float32) / 255
        x = torch.from_numpy(img).permute(2, 0, 1)[None].to("mps")
        with torch.inference_mode():
            y = model(x).clamp(0, 1)[0].permute(1, 2, 0).cpu().numpy()
        up = Image.fromarray((y * 255).round().astype("uint8"))
        up.save(os.path.join(out, f"{i}.png"))
        secs.append(round(time.monotonic() - t0, 2))
    gen_stats = json.load(open(os.path.join(src, "stats.json")))
    stats = {
        "arm": a.arm, "from": a.src, "weights": os.path.basename(a.weights), "scale": model.scale,
        "loadS": round(load_s, 1), "perImageS": secs, "steadySPerImage": round(sum(secs[1:]) / (len(secs) - 1), 2),
        "peakGB": round(torch.mps.driver_allocated_memory() / 1e9, 2), "size": list(up.size),
        "genPlusUpscaleSPerImage": round(gen_stats["steadySPerImage"] + sum(secs[1:]) / (len(secs) - 1), 1),
    }
    json.dump(stats, open(os.path.join(out, "stats.json"), "w"), indent=1)
    return stats


def sheet(a: argparse.Namespace) -> str:
    from PIL import Image, ImageDraw

    tile, crop = (270, 480), (360, 360)
    arms = [a.base, *a.arms]
    cw, rh = max(tile[0], crop[0]), tile[1] + crop[1] + 24
    page = Image.new("RGB", (len(PROMPTS) * cw, len(arms) * rh), "white")
    draw = ImageDraw.Draw(page)
    for r, arm in enumerate(arms):
        st = json.load(open(os.path.join(a.out, arm, "stats.json")))
        per = st.get("genPlusUpscaleSPerImage", st["steadySPerImage"])
        draw.text((4, r * rh + 4), f"{arm}  {st['size'][0]}x{st['size'][1]}  {per} s/image", fill="black")
        for c in range(len(PROMPTS)):
            img = Image.open(os.path.join(a.out, arm, f"{c}.png")).convert("RGB")
            canvas = img.resize(CANVAS, Image.BICUBIC)
            page.paste(img.resize(tile, Image.LANCZOS), (c * cw, r * rh + 24))
            x0, y0 = CANVAS[0] // 2 - crop[0] // 2, CANVAS[1] // 2 - crop[1] // 2
            page.paste(canvas.crop((x0, y0, x0 + crop[0], y0 + crop[1])), (c * cw, r * rh + 24 + tile[1]))
    path = os.path.join(a.out, "sheets", "-vs-".join(arms) + ".png")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    page.save(path)
    return path


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    g = sub.add_parser("gen"); g.add_argument("out"); g.add_argument("arm")
    g.add_argument("--scale", type=float, default=0.67); g.add_argument("--steps", type=int, default=4)
    g.add_argument("--model", default="mflux-community/flux2-klein-4b-mflux-q4")
    e = sub.add_parser("esrgan"); e.add_argument("out"); e.add_argument("arm"); e.add_argument("src")
    e.add_argument("--weights", required=True)
    s = sub.add_parser("sheet"); s.add_argument("out"); s.add_argument("base"); s.add_argument("arms", nargs="+")
    args = p.parse_args()
    print(json.dumps({"gen": gen, "esrgan": esrgan, "sheet": sheet}[args.cmd](args), indent=1))
