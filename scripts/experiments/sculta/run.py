"""The jumper's `setup` shot in Sculta alone: one script evaluated afresh for each frame, one camera file each.

  python3 scripts/experiments/sculta/run.py OUT [--frames 48] [--only 24]

SCULTA is the binary (v0.5.1, commit 6b63c23, `cargo build --release --locked -p sculta-cli`). Needs nothing else but ffmpeg."""
import argparse
import json
import math
import os
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SCULTA = os.environ.get("SCULTA", str(Path.home() / "Lab/refs/vendor/sculta/target/release/sculta"))
SCRIPT = Path(__file__).with_name("setup.sculta").read_text()
FPS, SHOT = 24, 73   # the Blender shot is 73 frames; its camera eases over all of them


def camera(f: int) -> dict:
    """The Blender scene's `setup` camera at frame f."""
    u = f / (SHOT - 1)
    u = u * u * (3 - 2 * u)
    eye, target = ([a + (b - a) * u for a, b in zip(*ends)] for ends in (((0.5, -7, 2.0), (0.25, -6.4, 1.95)), ((-0.72, 0, 1.58), (-0.72, 0, 1.64))))
    tall = 3.0 + (2.7 - 3.0) * u
    return {"eye": eye, "target": target, "up": [0, 0, 1], "width": 960, "height": 1664,   # twice the size: Sculta refuses --aa with a camera
            "fov_y_degrees": math.degrees(2 * math.atan(tall / 2 / math.dist(eye, target)))}


def frame(out: Path, f: int) -> float:
    script, cam, t0 = out / f"{f:04d}.sculta", out / f"{f:04d}.json", time.time()
    script.write_text(f"t = {f / FPS:.6f}\n{SCRIPT}")
    cam.write_text(json.dumps(camera(f)))
    r = subprocess.run([SCULTA, "render", "--scene", "--camera", cam, "--out", out / f"{f:04d}.png", script], capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f"frame {f}: sculta exited {r.returncode}\n{(r.stdout + r.stderr)[-2500:]}")
    return time.time() - t0


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("out", type=Path)
    p.add_argument("--frames", type=int, default=48)
    p.add_argument("--only", type=int)
    a = p.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    with ThreadPoolExecutor(3) as pool:
        took = list(pool.map(lambda f: frame(a.out, f), [a.only] if a.only is not None else range(a.frames)))
    print(f"{len(took)} frames in {time.time() - t0:.1f} s, {sum(took) / len(took):.2f} s each")
    if a.only is None:
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-framerate", str(FPS), "-i", a.out / "%04d.png", "-vf", "scale=480:832:flags=area", "-c:v", "libx264",
                        "-crf", "14", "-pix_fmt", "yuv420p", a.out / "setup.mp4"], check=True)
