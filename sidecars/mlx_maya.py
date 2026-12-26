"""Maya 2 Native on MLX, Hindi narration (ADR 0032 addendum).

Jobs: {unitId, text, outPath, voice, langCode, seed}. `text` is a group of lines joined by
"\\n" with their danda kept. Each result carries whisper-large-v3-turbo's word timings of
what was actually spoken — with NO prompt, so a dropped line is heard as dropped rather
than filled in from the text — which the caller uses to check coverage and to cut the
group into one clip per shot.

Mimi codec (kyutai/moshiko-pytorch-bf16) is CC-BY-4.0: see sidecars/NOTICE.md.
"""
from __future__ import annotations

import os
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _proto import log, serve  # noqa: E402

MODEL = os.environ.get("AVS_MAYA_MODEL", "maya-research/maya2-native")
CHECK = os.environ.get("AVS_MAYA_CHECK", "mlx-community/whisper-large-v3-turbo")


def load() -> Any:
    import numpy as np
    import mlx_whisper
    from mlx_audio.tts.utils import load_model

    log(f"loading {MODEL}")
    model = load_model(MODEL)
    log(f"warming {CHECK}")
    mlx_whisper.transcribe(np.zeros(16_000, dtype=np.float32), path_or_hf_repo=CHECK)
    return model


def handle(model: Any, job: dict[str, Any]) -> dict[str, Any]:
    import mlx.core as mx
    import mlx_whisper
    import numpy as np
    import soundfile as sf

    out_path = job["outPath"]
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    mx.random.seed(int(job.get("seed", 0)))
    chunks, sample_rate = [], 24_000
    for segment in model.generate(text=job["text"], voice=job.get("voice", "Ritvik"), lang_code=job.get("langCode", "hi")):
        chunks.append(np.asarray(segment.audio, dtype=np.float32).reshape(-1))
        sample_rate = int(getattr(segment, "sample_rate", sample_rate) or sample_rate)
    if not chunks:
        raise RuntimeError("model produced no audio")
    audio = np.concatenate(chunks)
    sf.write(out_path, audio, sample_rate)

    # Never conditioned on the window before: that is whisper's documented way into a repetition
    # loop. Words "heard" in over 2 s of silence are invented, and would hide a dropped line.
    heard = mlx_whisper.transcribe(
        out_path, path_or_hf_repo=CHECK, word_timestamps=True, language="hi",
        condition_on_previous_text=False, hallucination_silence_threshold=2.0,
    )
    words = []
    for seg in heard.get("segments", []):
        for w in seg.get("words", []):
            token = str(w.get("word", "")).strip()
            if token:
                start = int(round(float(w["start"]) * 1000))
                words.append({"word": token, "startMs": start, "endMs": max(start + 1, int(round(float(w["end"]) * 1000)))})
    return {
        "audioPath": out_path, "sampleRate": sample_rate,
        "audioDurationMs": int(round(len(audio) / sample_rate * 1000)), "words": words,
    }


if __name__ == "__main__":
    raise SystemExit(serve(load, handle))
