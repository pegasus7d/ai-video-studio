"""Whisper on MLX, for WORD-LEVEL timings.

Not transcription in the usual sense: the text is already known upstream, because the TTS
stage spoke it. What this adds is WHERE each word falls, which drives both the caption
cues and the image pacing — ranked third for perceived quality in docs/00-overview.md.

Jobs: {unitId, audioPath, text?}
"""
from __future__ import annotations

import os
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _proto import log, serve  # noqa: E402

MODEL = os.environ.get("AVS_STT_MODEL", "mlx-community/whisper-small-mlx")


def load() -> Any:
    import mlx_whisper

    # mlx_whisper has no separate load step; warm the weights with a short silence so the
    # first real unit is not charged for the download and compile.
    import numpy as np

    log(f"warming {MODEL}")
    mlx_whisper.transcribe(np.zeros(16_000, dtype=np.float32), path_or_hf_repo=MODEL)
    return MODEL


def handle(model: str, job: dict[str, Any]) -> dict[str, Any]:
    import mlx_whisper

    result = mlx_whisper.transcribe(
        job["audioPath"],
        path_or_hf_repo=model,
        word_timestamps=True,
        # The text is known, so bias decoding towards it rather than letting the model
        # invent wording that will not match the narration the viewer hears.
        initial_prompt=job.get("text") or None,
        # Pinned by the caller, never auto-detected. Whisper picks a language per
        # clip, and on a short or unclear one it guesses: a run of English narration
        # produced "more隐蔽的威胁，在故事中逐步显现。" and it reached the burned captions.
        language=job.get("language") or "en",
    )

    words: list[dict[str, Any]] = []
    for segment in result.get("segments", []):
        for w in segment.get("words", []):
            token = str(w.get("word", "")).strip()
            if not token:
                continue
            start = int(round(float(w["start"]) * 1000))
            end = int(round(float(w["end"]) * 1000))
            if end <= start:
                end = start + 1
            words.append({"word": token, "startMs": start, "endMs": end})

    if not words:
        raise RuntimeError("whisper returned no word timings")
    return {"words": words}


if __name__ == "__main__":
    raise SystemExit(serve(load, handle))
