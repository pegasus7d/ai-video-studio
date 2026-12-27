#!/bin/bash
# Two talking clips joined as a conversation, checked in the FILE: the dead air is off both
# ends, and the second voice is heard before its picture is seen.
#   scripts/check-conversation.sh <clip1> <clip2> <film.mp4>
set -euo pipefail
[ $# -eq 3 ] || { sed -n 2,4p "$0"; exit 2; }
A=$1; B=$2; F=$3
for f in "$A" "$B" "$F"; do [ -f "$f" ] || { echo "FAIL no such file: '$f'"; exit 1; }; done
bad=0; say() { if [ "$1" = 1 ]; then echo "ok    $2"; else echo "FAIL  $2"; bad=1; fi; }
yes() { awk "BEGIN{print ($1)?1:0}"; }
at() { awk "BEGIN{printf \"%.3f\", $1}"; }
len() { ffprobe -v error -show_entries format=duration -of csv=p=0 "$1"; }
ff() { ffmpeg -hide_banner -nostdin -nostats "$@" 2>&1; }
# Where sound above -40 dB starts and stops, as "start end" lines: the voices, in these clips.
heard() { ff -i "$1" -vn -af silencedetect=noise=-40dB:d=0.4 -f null - | awk -v d="$(len "$1")" '
  BEGIN{s=0} /silence_start/{e=$5; if (e>s+0.05) print s, e; open=1} /silence_end/{s=$5; open=0} END{if (!open && d>s+0.05) print s, d}'; }
echo "film   $F"
D=$(len "$F"); D1=$(len "$A"); D2=$(len "$B")
say "$(yes "$D < $D1+$D2-0.5")" "shorter than the two clips end to end: $(at "$D") s (< $(at "$D1+$D2") s)"
H=$(heard "$F"); first=$(head -1 <<< "$H" | cut -d' ' -f1); last=$(tail -1 <<< "$H" | cut -d' ' -f2)
say "$(yes "$first<=0.5")" "somebody is heard within 0.5 s of the start: $(at "$first") s"
say "$(yes "$D-$last<=0.5")" "and within 0.5 s of the end: $(at "$D-$last") s before it"
# The one hard cut in the picture. Its strongest change of scene, so no threshold decides it.
CUT=$(ff -i "$F" -an -vf "select='gte(scene,0)',metadata=print" -f null - | awk '
  /pts_time/{sub(/.*pts_time:/,""); t=$1} /scene_score/{sub(/.*=/,""); if ($1+0>m) {m=$1+0; at=t}} END{print at}')
# The second voice, found by its own sound: where the film matches the clip best (cross-correlation).
find_voice() { python3 -I - "$B" "$1" "$(heard "$B" | tail -1 | cut -d' ' -f1)" <<'P'
import array, subprocess, sys
R = 1000  # envelope samples are enough to place a voice within a few ms
def pcm(f):
    raw = subprocess.run(["ffmpeg","-v","error","-i",f,"-vn","-ac","1","-ar","8000","-f","s16le","-"],capture_output=True,check=True).stdout
    a = array.array("h"); a.frombytes(raw[:len(raw)//2*2]); n = 8000//R
    return [sum(abs(x) for x in a[i:i+n])/n for i in range(0,len(a)-n,n)]
clip, film, start = pcm(sys.argv[1]), pcm(sys.argv[2]), float(sys.argv[3])
s = int(start*R); piece = clip[s:s+900]; best = (-2, 0)
def corr(x, y):
    mx, my = sum(x)/len(x), sum(y)/len(y)
    num = sum((a-mx)*(b-my) for a,b in zip(x,y)); den = (sum((a-mx)**2 for a in x)*sum((b-my)**2 for b in y))**.5
    return num/den if den else -1
for step, span in ((10, range(0, len(film)-len(piece), 10)), (1, None)):
    span = span or range(max(0,best[1]-10), min(len(film)-len(piece), best[1]+11))
    for i in span: best = max(best, (corr(piece, film[i:i+len(piece)]), i))
print(f"{best[1]/R:.3f} {best[0]:.3f}")
P
}
read -r VOICE MATCH <<< "$(find_voice "$F")"; read -r _ OTHER <<< "$(find_voice "$A")"
say "$(yes "$MATCH>=0.75 && $OTHER<0.75")" "the second clip's voice is in the film: it matches its file $MATCH (>= 0.75; the first clip's sound matches it $OTHER)"
GAP=$(awk -v v="$VOICE" '$1<=v+0.1 && $2>v {print ($1>v-0.4 && NR>1) ? $1-end : 0; exit} {end=$2}' <<< "$H")
say "$(yes "${GAP:-9}<=1")" "no dead air where the clips meet: ${GAP:-?} s of quiet before the answer (<= 1; under 0.4 counts as 0)"
say "$(yes "$VOICE<$CUT && $CUT-$VOICE<1")" "and starts before its picture: heard at $VOICE s, the picture cuts at $(at "$CUT") s, $(at "$CUT-$VOICE") s later"
[ "$bad" = 0 ] && echo PASS || { echo FAILED; exit 1; }
