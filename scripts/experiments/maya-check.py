"""Whisper's check of saved Maya takes: the old arguments against the new ones.

  sidecars/.venv/bin/python scripts/experiments/maya-check.py <run dir>...

Each run dir holds maya/maya-*.wav. Takes are scored one by one, then joined into one long
clip and that clip twice (more than one whisper window), against the run's narration. CER
folds nukta, chandrabindu and anusvara.
"""
import glob
import os
import re
import sys
import tempfile
import unicodedata

import mlx_whisper
import numpy as np
import soundfile as sf

TURBO = "mlx-community/whisper-large-v3-turbo"
ARMS = {"old": {}, "new": {"condition_on_previous_text": False, "hallucination_silence_threshold": 2.0}}


def fold(s: str) -> str:
    s = unicodedata.normalize("NFD", s)
    return re.sub(r"[़ँं।]|[^ऀ-ॿ]", "", s)


def cer(ref: str, hyp: str) -> float:
    d = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        p, d[0] = d[0], i
        for j, h in enumerate(hyp, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (r != h))
    return d[-1] / max(len(ref), 1)


for run in sys.argv[1:]:
    ref = fold(open(os.path.join(run, "fixture/narration.txt"), encoding="utf-8").read())
    takes = [sf.read(f, dtype="float32") for f in sorted(glob.glob(os.path.join(run, "maya/maya-????.wav")))]
    rate = takes[0][1]
    joined = np.concatenate([a for a, _ in takes])
    long = np.concatenate([joined, np.zeros(int(rate * 3), dtype="float32"), joined])
    for name, args in ARMS.items():
        def hear(audio):
            path = os.path.join(tempfile.gettempdir(), "maya-check.wav")
            sf.write(path, audio, rate)
            r = mlx_whisper.transcribe(path, path_or_hf_repo=TURBO, word_timestamps=True, language="hi", **args)
            words = [w for s in r["segments"] for w in s.get("words", [])]
            back = sum(1 for a, b in zip(words, words[1:]) if b["start"] < a["end"] - 0.05)
            return fold(r["text"]), len(words), back
        short = "".join(hear(a)[0] for a, _ in takes)
        text, n, back = hear(joined)
        text2, n2, back2 = hear(long)
        print(f"{os.path.basename(run)} {name}: takes ({'/'.join(f'{len(a) / rate:.0f}' for a, _ in takes)} s) CER {cer(ref, short) * 100:.1f}% | "
              f"joined {len(joined) / rate:.0f} s CER {cer(ref, text) * 100:.1f}% ({n} words) | "
              f"twice {len(long) / rate:.0f} s CER {cer(ref + ref, text2) * 100:.1f}% ({n2} words, {back2} out of order)", flush=True)
