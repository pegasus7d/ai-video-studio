"""Stable Audio 3 medium, sound effects (ADR 0055). Runs in sidecars/.venv-sa3 on Stability's own MLX code.

Jobs: {unitId, outPath, prompt, seconds, seed}. One 44.1 kHz stereo take each; the caller checks and trims it.
Their command line is called in this process, once a job: it loads each part, uses it and frees it, so the peak is the
largest part (about 3.4 GB) and not all of them.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

CODE, MODEL = Path(os.environ["AVS_SA3_CODE"]), Path(os.environ["AVS_SA3_MODEL"])
os.environ["HF_HUB_OFFLINE"] = "1"  # nothing is fetched at run time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _proto import log, serve  # noqa: E402


def load() -> Any:
    log("loading Stable Audio 3")
    sys.path[:0] = [str(CODE / "scripts"), str(CODE)]
    import sa3_mlx

    # Their weights are looked for inside the checkout, and downloaded when missing. Ours are the pinned download.
    sa3_mlx.ensure_local = lambda rel, *_a, **_k: MODEL / "MLX" / Path(rel).name
    sa3_mlx.is_present = lambda rel: (MODEL / "MLX" / Path(rel).name).exists()
    return sa3_mlx


def handle(sa3: Any, job: dict[str, Any]) -> dict[str, Any]:
    sys.argv = ["sa3_mlx.py", "--prompt", job["prompt"], "--dit", "medium", "--decoder", "same-l",
                "--seconds", str(job["seconds"]), "--seed", str(job["seed"]), "--out", job["outPath"]]
    try:
        sa3.main()
    except SystemExit as err:  # how a command line says no
        if err.code not in (None, 0):
            raise RuntimeError(f"Stable Audio refused it: {err.code}") from err
    log(f"memory: MLX peak {sa3._CUMULATIVE_PEAK_B / 1e9:.2f} GB")
    return {"audioPath": job["outPath"]}


if __name__ == "__main__":
    raise SystemExit(serve(load, handle))
