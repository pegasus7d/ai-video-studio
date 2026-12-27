"""The Hindi voices that take a feeling a line (ADR 0053): Libra-TTS.

Jobs: {unitId, text, outPath, voice, seed, langCode, control}. `control` is the tool's own: a style and tags for
Libra. Each result carries the words whisper heard, with no prompt, so a
line that was not said is heard as not said. AVS_VOICES is the folder `bun run sidecar:install:voices` fills.
"""
from __future__ import annotations

import os
import sys
from typing import Any, Callable

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from _proto import log, serve  # noqa: E402

ENGINE, HOME = os.environ["AVS_VOICE_ENGINE"], os.environ["AVS_VOICES"]
CHECK = os.environ.get("AVS_VOICE_CHECK", "mlx-community/whisper-large-v3-turbo")
Say = Callable[[dict[str, Any]], "tuple[Any, int]"]


def libra() -> Say:
    sys.path.insert(0, f"{HOME}/src/libra")
    from libra_tts import LibraTTS

    model = LibraTTS(model=f"{HOME}/libra", backend="mlx")
    return lambda j: (model.synthesize(j["control"].get("before", "") + j["text"], voice=j["voice"], style=j["control"].get("style"),
                                       lang=j["langCode"], seed=j["seed"]), model.sample_rate)


def load() -> Say:
    import mlx_whisper
    import numpy as np

    log(f"loading {ENGINE}")
    say = {"libra": libra}[ENGINE]()
    mlx_whisper.transcribe(np.zeros(16_000, dtype=np.float32), path_or_hf_repo=CHECK)
    return say


def handle(say: Say, job: dict[str, Any]) -> dict[str, Any]:
    import mlx_whisper
    import numpy as np
    import soundfile as sf

    audio, rate = say(job)
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    if audio.size == 0:
        raise RuntimeError("the voice made no sound")
    sf.write(job["outPath"], audio, rate)
    heard = mlx_whisper.transcribe(job["outPath"], path_or_hf_repo=CHECK, word_timestamps=True, language=job["langCode"],
                                   condition_on_previous_text=False, hallucination_silence_threshold=2.0)
    words = [{"word": w["word"].strip(), "startMs": int(w["start"] * 1000), "endMs": int(w["end"] * 1000)}
             for s in heard.get("segments", []) for w in s.get("words", []) if w["word"].strip()]
    return {"audioPath": job["outPath"], "sampleRate": rate, "audioDurationMs": int(round(audio.size / rate * 1000)), "words": words}


if __name__ == "__main__":
    raise SystemExit(serve(load, handle))
