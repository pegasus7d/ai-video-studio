"""FLUX.2-klein or Z-Image Turbo on MLX via mflux (AVS_IMAGE_VARIANT). Jobs: {unitId, prompt, outPath, width, height, seed, steps}.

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

    if VARIANT == "z_image_turbo":
        from mflux.models.z_image.variants.z_image import ZImage

        log(f"imports done in {_t.monotonic() - _t0:.1f}s; loading {VARIANT} from {MODEL_PATH}")
        # Guidance is not passed anywhere: mflux pins it to 0 for the turbo model, as its card does.
        return ZImage(model_config=ModelConfig.z_image_turbo(), quantize=None, model_path=MODEL_PATH)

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
    import mlx.core as mx
    from PIL import Image

    out_path = job["outPath"]
    os.makedirs(os.path.dirname(out_path), exist_ok=True)

    log(f"generating {job.get('width')}x{job.get('height')} steps={job.get('steps', 4)}")
    # image_path turns this into img2img: the reference supplies the subject, the
    # prompt supplies the treatment. A diffusion model cannot invent a specific
    # licensed character, but it can restyle a still of one.
    extra = {}
    ref = job.get("referencePath")
    if ref:
        extra["image_path"] = ref
        extra["image_strength"] = float(job.get("imageStrength", 0.55))
        log(f"img2img from {os.path.basename(ref)} strength={extra['image_strength']}")

    image = model.generate_image(
        seed=int(job.get("seed", 0)),
        prompt=job["prompt"],
        num_inference_steps=int(job.get("steps", 4)),
        width=int(job.get("width", 1024)),
        height=int(job.get("height", 1024)),
        **extra,
    )
    image.save(path=out_path, overwrite=True)

    # Report what was PRODUCED, not what was asked for. mflux rounds both dimensions down
    # to a multiple of 16 — a 960x540 request yields 960x528 — and echoing the request
    # would put a measurement in the manifest that is simply untrue (ADR 0010).
    with Image.open(out_path) as img:
        width, height = img.size

    requested = (int(job.get("width", 1024)), int(job.get("height", 1024)))
    if (width, height) != requested:
        log(f"requested {requested[0]}x{requested[1]}, model produced {width}x{height} "
            f"(mflux rounds to multiples of 16)")

    # MLX allocates through unified memory, which RSS reports inconsistently — sampling
    # `ps` during a generation showed anything from 0.06 to 3.18 GB. MLX's own counter is
    # the only trustworthy number, and ramGB in the provider meta should come from it
    # rather than from a guess.
    peak_gb = round(mx.get_peak_memory() / 1e9, 2)
    log(f"mlx peak memory: {peak_gb} GB")

    return {"imagePath": out_path, "width": width, "height": height, "peakMemoryGB": peak_gb}


if __name__ == "__main__":
    raise SystemExit(serve(load, handle))
