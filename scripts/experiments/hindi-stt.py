"""Hindi caption timing: whisper-small against large-v3-turbo, as the stt sidecar asks them.

  sidecars/.venv/bin/python scripts/experiments/hindi-stt.py <main checkout> <run id>...

For each spoken line: how many of the script's words the model heard (nukta and nasal marks
folded), and how far its first and last word sit from where the voice's energy starts and stops.
"""
import difflib
import json
import re
import sqlite3
import sys
import unicodedata

import mlx_whisper
import numpy as np
import soundfile as sf

MODELS = {"small": "mlx-community/whisper-small-mlx", "turbo": "mlx-community/whisper-large-v3-turbo"}
root, runs = sys.argv[1], sys.argv[2:]
db = sqlite3.connect(f"file:{root}/artifacts/manifest.db?mode=ro&immutable=1", uri=True)


def fold(s):
    s = unicodedata.normalize("NFD", s)
    return [w for w in (re.sub(r"[़ँं]|[^ऀ-ॣ]", "", x) for x in s.split()) if w]


def voiced(path):
    a, r = sf.read(path, dtype="float32")
    win = r // 100
    rms = np.sqrt(np.mean(a[: len(a) // win * win].reshape(-1, win) ** 2, axis=1))
    loud = np.where(rms > rms.max() * 0.06)[0]
    return loud[0] * 10, (loud[-1] + 1) * 10


lines = []
for run in runs:
    beats = json.loads(db.execute("select a.out from artifacts a join run_artifacts r on r.artifact_id=a.id where r.run_id=? and a.stage='beats'", (run,)).fetchone()[0])["beats"]
    for unit, out in db.execute("select a.unit_id, a.out from artifacts a join run_artifacts r on r.artifact_id=a.id where r.run_id=? and a.stage='tts' order by a.unit_id", (run,)):
        lines.append((beats[int(unit.split("-")[-1])]["text"], json.loads(out)["audioPath"]))

for name, repo in MODELS.items():
    want = heard = 0
    start, end = [], []
    for text, path in lines:
        r = mlx_whisper.transcribe(path, path_or_hf_repo=repo, word_timestamps=True, initial_prompt=text, language="hi")
        words = [w for s in r["segments"] for w in s.get("words", []) if w["word"].strip()]
        ref, hyp = fold(text), fold(" ".join(w["word"].strip() for w in words))
        want += len(ref)
        heard += sum(b.size for b in difflib.SequenceMatcher(None, ref, hyp, autojunk=False).get_matching_blocks())
        if words:
            a, b = voiced(path)
            start.append(abs(words[0]["start"] * 1000 - a))
            end.append(abs(words[-1]["end"] * 1000 - b))
    print(f"{name}: {len(lines)} lines, {heard}/{want} script words heard; first word off by {np.median(start):.0f} ms median / {np.max(start):.0f} max; "
          f"last word {np.median(end):.0f} / {np.max(end):.0f}", flush=True)
