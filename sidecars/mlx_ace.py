"""ACE-Step 1.5 turbo, instrumental music beds (ADR 0035). Runs in sidecars/.venv-ace.

Jobs: {unitId, outPath, caption, bpm, keyscale, seconds, seed, steps}. One 48 kHz stereo take
each; the caller cuts, fades and levels it.

The parts are loaded one by one rather than through `initialize_service`, for three reasons:
- it treats the 1.7B language model as required and downloads it when it is missing;
- it overwrites the model code inside the checkpoint folder, which here is the shared HF cache;
- it holds the DiT twice, both in float32 (torch and MLX): 29 GB at its peak, against 13 GB here.
"""
from __future__ import annotations

import os
import shutil
import sys
from pathlib import Path
from types import SimpleNamespace
from typing import Any

WORK = Path(os.environ["AVS_ACE_WORK"])
# Nothing is fetched at run time, and the model code transformers copies stays in the run's folder.
os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_MODULES_CACHE=str(WORK / "modules"),
                  ACESTEP_DISABLE_TQDM="1", TOKENIZERS_PARALLELISM="false")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _proto import log, serve  # noqa: E402

DIT = "acestep-v15-turbo"


def checkpoint() -> Path:
    """The downloaded weights with the PINNED package's model code beside them, never the repo's."""
    import acestep

    snapshot, view = Path(os.environ["AVS_ACE_MODEL"]), WORK / "checkpoint"
    shutil.rmtree(view, ignore_errors=True)
    (view / DIT).mkdir(parents=True)
    for part in ("vae", "Qwen3-Embedding-0.6B"):
        (view / part).symlink_to(snapshot / part)
    for f in (snapshot / DIT).iterdir():
        if f.is_file() and f.suffix != ".py":
            (view / DIT / f.name).symlink_to(f)
    for f in (Path(acestep.__file__).parent / "models" / "turbo").glob("*.py"):
        shutil.copy(f, view / DIT / f.name)
    return view


def load() -> Any:
    import gc

    import mlx.core as mx
    import torch
    from acestep.handler import AceStepHandler
    from acestep.models.mlx.dit_convert import convert_decoder_weights
    from acestep.models.mlx.dit_model import MLXDiTDecoder

    view = str(checkpoint())
    h = AceStepHandler()
    # Peak footprint: 29 GB at the package's settings, 13 GB with these. Torch only encodes the
    # prompt, so it stays on the CPU (its MPS pool alone held 9.4 GB); the VAE decodes in tiles
    # of 256 latent frames (10 s); MLX keeps at most 1 GB of freed buffers.
    h.device, h.dtype = "cpu", torch.bfloat16
    h.mlx_vae_chunk_size = 256
    mx.set_cache_limit(1 << 30)
    log("loading ACE-Step 1.5 turbo")
    h._load_main_model_from_checkpoint(model_checkpoint_path=f"{view}/{DIT}", device="cpu",
                                       use_flash_attention=False, compile_model=False, quantization=None)

    # The decoder moves to MLX a tensor at a time in bfloat16, then its torch copy is dropped.
    weights = []
    for key, value in h.model.decoder.state_dict().items():
        one = SimpleNamespace(decoder=SimpleNamespace(state_dict=lambda k=key, v=value: {k: v}))
        for name, array in convert_decoder_weights(one):
            array = array.astype(mx.bfloat16)
            mx.eval(array)
            weights.append((name, array))
    decoder = MLXDiTDecoder.from_config(h.config)
    decoder.load_weights(weights)
    decoder.materialize_static_buffers()
    h.mlx_decoder, h.use_mlx_dit, h.mlx_dit_compiled = decoder, True, False
    h.model.decoder = None
    del weights, value, one
    gc.collect()

    h._load_vae_model(checkpoint_dir=view, device="cpu", compile_model=False, vae_variant=None)
    h._load_text_encoder_and_tokenizer(checkpoint_dir=view, device="cpu")
    if not h._init_mlx_vae():
        raise RuntimeError("the MLX VAE did not load")
    return h


def live(audio: Any, rate: int) -> Any:
    """The take up to its last sound. Turbo can stop 2 s early and pad with silence, cut dead."""
    import numpy as np

    win = rate // 20
    windows = audio[: len(audio) // win * win].reshape(-1, win, audio.shape[1])
    loud = np.flatnonzero(np.sqrt((windows**2).mean(axis=(1, 2))) > 0.003)  # -50 dBFS
    return audio[: (loud[-1] + 1) * win] if len(loud) else audio


def handle(h: Any, job: dict[str, Any]) -> dict[str, Any]:
    import mlx.core as mx
    import soundfile as sf
    import torch

    res = h.generate_music(
        captions=job["caption"], lyrics="[Instrumental]", vocal_language="unknown",
        bpm=job["bpm"], key_scale=job["keyscale"], time_signature="4",
        audio_duration=float(job["seconds"]), batch_size=1,
        # shift 3 is the package's own advice for turbo, which ignores guidance_scale.
        inference_steps=int(job["steps"]), shift=3.0, guidance_scale=1.0,
        use_random_seed=False, seed=int(job["seed"]),
    )
    if not res.get("success") or not res.get("audios"):
        raise RuntimeError(res.get("error") or res.get("status_message") or "no audio")
    audio = res["audios"][0]["tensor"].float().cpu()
    if not torch.isfinite(audio).all():
        raise RuntimeError("the take has NaN samples")
    rate = int(res["audios"][0]["sample_rate"])
    audio = audio / audio.abs().max().clamp(min=1e-6) * 0.89  # -1 dBFS: 16-bit must not clip
    take = live(audio.T.numpy(), rate)
    sf.write(job["outPath"], take, rate, subtype="PCM_16")
    log(f"memory: MLX peak {mx.get_peak_memory() / 1e9:.2f} GB")
    return {"audioPath": job["outPath"], "audioDurationMs": round(len(take) / rate * 1000)}


if __name__ == "__main__":
    raise SystemExit(serve(load, handle))
