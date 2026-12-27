#!/bin/bash
# Is there music in this film, and does it make room for the voice? Compares the film with the
# same film without music, by listening to both files: what is left when one is taken from the other IS the music.
#   scripts/check-music.sh <without.mp4> <with.mp4>
set -euo pipefail
cd "$(dirname "$0")/.."
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
for i in 1 2; do ffmpeg -v error -nostdin -y -i "${!i}" -vn -ac 1 -ar 16000 "$W/$i.wav"; echo "film$i  $(realpath "${!i}")"; done
[ -x sidecars/.venv/bin/python ] || { echo "FAIL needs the sidecar venv"; exit 1; }
sidecars/.venv/bin/python - "$W/1.wav" "$W/2.wav" <<'PY'
import sys, wave, numpy as np
sys.path.insert(0, "sidecars")
out = sys.stdout
from mlx_stt import was_said
import mlx_whisper
RATE = 16000
def pcm(p):
    with wave.open(p) as w: return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float64) / 32768
def words(p):
    r = mlx_whisper.transcribe(p, path_or_hf_repo="mlx-community/whisper-small-mlx", word_timestamps=True, language="en")
    return [w for s in r["segments"] if was_said(s) for w in s["words"]]
bad = []
def say(ok, text):
    print("ok   " if ok else "FAIL ", text, file=out)
    if not ok: bad.append(text)
db = lambda x: 10 * np.log10(np.mean(x ** 2) + 1e-12)
a, b = pcm(sys.argv[1]), pcm(sys.argv[2])
say(abs(len(a) - len(b)) < RATE / 10, f"the two films are one length: {len(a)/RATE:.2f} s, {len(b)/RATE:.2f} s")
n = min(len(a), len(b)); a, b = a[:n], b[:n]
music = b - a * (a @ b) / (a @ a)
said = words(sys.argv[1])
speech, clear = np.zeros(n, bool), np.ones(n, bool)
for w in said:
    speech[int(w["start"] * RATE):int(w["end"] * RATE)] = True
    clear[max(0, int((w["start"] - .4) * RATE)):int((w["end"] + .9) * RATE)] = False
clear[:RATE * 2] = False; clear[-RATE * 2:] = False  # its own fades
under, alone, film = db(music[speech]), db(music[clear]), db(a[clear])
say(alone > -50, f"there is music where nobody speaks: {alone:.1f} dB, {film - alone:.1f} dB under the clips' own sound")
say(4 <= alone - under <= 8, f"it steps back under the words: {alone - under:.1f} dB lower (4 to 8)")
# Loud or quiet, a sound that is not speech must not push it down.
sec = [slice(i, i + RATE // 2) for i in range(0, n - RATE // 2, RATE // 2) if clear[i:i + RATE // 2].all()]
if len(sec) >= 4:
    sec.sort(key=lambda s: db(a[s])); half = len(sec) // 2
    q, l = (np.mean([db(music[s]) for s in x]) for x in (sec[:half], sec[half:]))
    say(abs(q - l) < 3, f"and not under other sounds: {q:.1f} dB in the quiet half, {l:.1f} dB in the loud half")
tail = db(music[-RATE // 4:]); say(alone - tail > 6, f"it fades out at the end: {tail:.1f} dB in the last quarter second")
bare = lambda ws: ["".join(c for c in w["word"].lower() if c.isalnum()) for w in ws]
x, y = bare(said), bare(words(sys.argv[2]))
import difflib
same = difflib.SequenceMatcher(None, x, y).ratio()
say(len(x) > 0 and same >= .9, f"every word is still understood: {same*100:.0f}% of {len(x)} words read the same")
print("PASS" if not bad else "FAILED", file=out); sys.exit(1 if bad else 0)
PY
