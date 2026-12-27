#!/bin/bash
# That a film has no long quiet left in it and lost no word, read from the FILE.
#   scripts/check-pauses.sh <shorter than, s> <film.mp4> <clip> ...   the clips in film order
# Loads Whisper: take the heavy lock.
set -euo pipefail
[ $# -ge 3 ] || { sed -n 2,4p "$0"; exit 2; }
MAX=$1 F=$2; shift 2
PY=$(dirname "$0")/../sidecars/.venv/bin/python
bad=0; say() { if [ "$1" = 1 ]; then echo "ok    $2"; else echo "FAIL  $2"; bad=1; fi; }
yes() { awk "BEGIN{print ($1)?1:0}"; }
echo "film   $F"
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$F")
say "$(yes "$D<$MAX")" "shorter: $D s (< $MAX s)"
Q=$(ffmpeg -hide_banner -nostdin -nostats -i "$F" -vn -af silencedetect=noise=-35dB:d=0.1 -f null - 2>&1 | sed -n 's/.*silence_duration: \([0-9.]*\).*/\1/p' | sort -rn | head -1)
say "$(yes "${Q:-0}<=0.6")" "longest quiet anywhere (-35 dB): ${Q:-0} s (<= 0.6)"
HF_HUB_DISABLE_PROGRESS_BARS=1 "$PY" - "$F" "$@" <<'P' || bad=1
import re, sys, mlx_whisper
def said(f):
    r = mlx_whisper.transcribe(f, path_or_hf_repo="mlx-community/whisper-small-mlx", language="en", temperature=0.0, condition_on_previous_text=False)
    return re.findall(r"[a-z']+", r["text"].lower())
film, clips = said(sys.argv[1]), [w for c in sys.argv[2:] for w in said(c)]
ok = film == clips
print(("ok    " if ok else "FAIL  ") + f"Whisper hears the same {len(clips)} words: “{' '.join(film)}”" + ("" if ok else f"; the clips say “{' '.join(clips)}”"))
sys.exit(not ok)
P
[ "$bad" = 0 ] && echo PASS || { echo FAILED; exit 1; }
