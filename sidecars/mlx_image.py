"""FLUX.2-klein on MLX via mflux. Jobs: {unitId, prompt, outPath, width, height, seed, steps}.

The heavy model of the pipeline: one spawn per batch matters most here. Reloading FLUX
per image would add 6-10s each and brutal thermal churn on a fanless machine (ADR 0002).
"""
from __future__ import annotations

import os
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _proto import log, serve  # noqa: E402

VARIANT = os.environ.get("AVS_IMAGE_VARIANT", "flux2_klein_4b")

# A PRE-QUANTIZED mflux build, not the upstream repo. The upstream FLUX.2-klein-4B repo
# is 23.7 GB because it bundles every precision; the q4 build is 4.6 GB and is what
# actually gets loaded. Downloading 24 GB to quantize it locally is 19 GB of waste.
MODEL_PATH = os.environ.get("AVS_IMAGE_MODEL_PATH", "mflux-community/flux2-klein-4b-mflux-q4")
# OFF by default. It is supported for klein-4B, but it pulls a SEPARATE model
# (AiArtLab/qwen3-0.6b-4b-adapter) plus encoder weights that the q4 repo does not ship —
# a second silent download on top of the 4.6 GB we already have. The repo's own
# text_encoder/0+1 are already on disk, so the default should use them.
SMALL_TEXT_ENCODER = os.environ.get("AVS_IMAGE_SMALL_TEXT_ENCODER", "0") == "1"


def load() -> Any:
    # Log BEFORE the imports. mflux pulls in torch and transformers, which is the slowest
    # phase of a cold start — and with the first log after it, a stuck import is
    # indistinguishable from a hung process. Found the hard way.
    log("importing mflux (torch, transformers) ...")
    import time as _t

    _t0 = _t.monotonic()
    from mflux.models.common.config.model_config import ModelConfig
    from mflux.models.flux2.variants.txt2img.flux2_klein import Flux2Klein

    log(f"imports done in {_t.monotonic() - _t0:.1f}s")

    model_path = MODEL_PATH or None
    log(f"loading {VARIANT} from {model_path or 'upstream'} "
        f"(small_text_encoder={SMALL_TEXT_ENCODER})")
    return Flux2Klein(
        model_config=getattr(ModelConfig, VARIANT)(),
        # Already quantized on disk, so no runtime quantization pass.
        quantize=None,
        model_path=model_path,
        # 16 GB: the small text encoder keeps peak resident memory inside the budget the
        # Governor reserves, and this genre does not need long-prompt fidelity.
        small_text_encoder=SMALL_TEXT_ENCODER,
    )


def handle(model: Any, job: dict[str, Any]) -> dict[str, Any]:
    out_path = job["outPath"]
    os.makedirs(os.path.dirname(out_path), exist_ok=True)

    log(f"generating {job.get('width')}x{job.get('height')} steps={job.get('steps', 4)}")
    image = model.generate_image(
        seed=int(job.get("seed", 0)),
        prompt=job["prompt"],
        num_inference_steps=int(job.get("steps", 4)),
        width=int(job.get("width", 1024)),
        height=int(job.get("height", 1024)),
    )
    image.save(path=out_path, overwrite=True)
    return {"imagePath": out_path, "width": int(job.get("width", 1024)),
            "height": int(job.get("height", 1024))}


if __name__ == "__main__":
    raise SystemExit(serve(load, handle))
