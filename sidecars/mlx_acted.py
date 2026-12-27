"""The Hindi voices that take a feeling a line (ADR 0053): Libra-TTS, ZONOS3-Mini and VoxCPM2, one a process.

Jobs: {unitId, text, outPath, voice, seed, langCode, control}. `control` is the tool's own: a style and tags for
Libra, dials for ZONOS3, a description for VoxCPM2. Each result carries the words whisper heard, with no prompt, so a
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


def zonos3() -> Say:
    root = f"{HOME}/src/zonos3"
    sys.path[:0] = [f"{root}/model/src", f"{root}/servers/mlx/src"]
    sys.path.append(f"{HOME}/packages")
    import numpy as np
    import torch
    from zonos3.tts.plan import Speaker
    from zonos3_mlx.engine import Engine
    from zonos3_mlx.scheduler import Scheduler
    from zonos3_mlx.tools import _read_audio

    engine = Engine.load(f"{HOME}/zonos3/gguf/backbone-ptq.gguf")
    if not engine.steer_bundle:
        raise RuntimeError("steer.gguf is not there: no line could have a feeling")
    scheduler = Scheduler(engine, batch=2)
    scheduler.start(warmup=False)
    speakers: dict[str, Any] = {}

    def say(j: dict[str, Any]) -> tuple[Any, int]:
        v = j["voice"]
        if v not in speakers:
            heard = scheduler.submit(engine.speaker_encoder.embed, _read_audio(f"{root}/assets/default_voices/Hindi/{v}.wav")).result()
            speakers[v] = Speaker("embedding", embedding=torch.from_numpy(np.asarray(heard, dtype=np.float32).reshape(-1)))
        ask = {"text": j["text"], "stream": False, "language": j["langCode"], "seed": j["seed"], "speaker_mode": "embedding"}
        if j["control"].get("controls"):
            ask["controls"] = j["control"]["controls"]
        return scheduler.synthesize(ask, speakers[v]).pcm, 44_100

    return say


def voxcpm2() -> Say:
    import mlx.core as mx
    import numpy as np
    from mlx_audio.tts.utils import load_model

    mx.set_cache_limit(1 << 30)  # without it the program grew to 26 GB over 13 lines
    model = load_model(f"{HOME}/voxcpm2")

    def say(j: dict[str, Any]) -> tuple[Any, int]:
        mx.random.seed(j["seed"])
        # A slow whisper took 0.13 s a letter, and a step is 0.16 s: twice that is a voice that has lost its line.
        steps = min(200, 25 + 2 * len(j["text"]))
        out = model.generate(text=j["control"].get("before", "") + j["text"], instruct=j["control"]["instruct"], max_tokens=steps,
                             ref_audio=f"{HERE}/voices/{j['voice']}.flac")
        return np.concatenate([np.asarray(r.audio, dtype=np.float32).reshape(-1) for r in out]), model.sample_rate

    return say


def load() -> Say:
    import mlx_whisper
    import numpy as np

    log(f"loading {ENGINE}")
    say = {"libra": libra, "zonos3": zonos3, "voxcpm2": voxcpm2}[ENGINE]()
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
    code = serve(load, handle)
    sys.stderr.flush()
    os._exit(code)  # ZONOS3's scheduler keeps a thread that would keep the process
