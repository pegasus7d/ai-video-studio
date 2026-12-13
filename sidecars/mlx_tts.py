"""Kokoro TTS on MLX. Jobs: {unitId, text, outPath, voice?, speed?, langCode?}.

langCode is the voice name's first letter ("h" Hindi); without it a Hindi voice reads
Devanagari by English rules."""
from __future__ import annotations

import os
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _proto import log, serve  # noqa: E402

MODEL = os.environ.get("AVS_TTS_MODEL", "prince-canuma/Kokoro-82M")
DEFAULT_VOICE = os.environ.get("AVS_TTS_VOICE", "af_heart")


def load() -> Any:
    from mlx_audio.tts.utils import load_model

    log(f"loading {MODEL}")
    return load_model(MODEL)


def handle(model: Any, job: dict[str, Any]) -> dict[str, Any]:
    import numpy as np
    import soundfile as sf

    text = job["text"]
    out_path = job["outPath"]
    os.makedirs(os.path.dirname(out_path), exist_ok=True)

    chunks = []
    sample_rate = 24_000
    for segment in model.generate(
        text=text,
        voice=job.get("voice", DEFAULT_VOICE),
        speed=float(job.get("speed", 1.0)),
        lang_code=job.get("langCode", "a"),
    ):
        chunks.append(np.asarray(segment.audio, dtype=np.float32).reshape(-1))
        sample_rate = int(getattr(segment, "sample_rate", sample_rate) or sample_rate)

    if not chunks:
        raise RuntimeError("model produced no audio")

    audio = np.concatenate(chunks)
    sf.write(out_path, audio, sample_rate)
    return {
        "audioPath": out_path,
        "sampleRate": sample_rate,
        "audioDurationMs": int(round(len(audio) / sample_rate * 1000)),
    }


if __name__ == "__main__":
    raise SystemExit(serve(load, handle))
