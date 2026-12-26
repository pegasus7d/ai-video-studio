#!/bin/bash
# compare.sh <h3.mp4> <out-dir> [reel.mp4]: our reel (left) beside an H3 clip (right).
#   side-by-side-<name>.mp4   both from their first frame; the shorter one holds its last. Audio track 1 is H3's, track 2 the reel's
#   sheet-time-<name>.png     the same timestamps, every 0.6 s: reel on top, H3 below
#   sheet-beat-<name>.png     the same story beats: run, crouch, take-off, flip, landing, pop up, boy before, boy cheers
#   sheet-cuts-<name>.png     H3 at each cut: three frames before, three after, to see that the action goes on and is not redone
#   sheet-shots-<name>.png    H3 at 8 fps, to count the jumps by eye
#   numbers on stdout         both at 24 fps and 352 wide, because YDIF depends on frame rate and size
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
H=$1 O=$2 R=${3:-$HOME/Lab/refs/evidence/jumper-2026-12-26/reel-v2b-sound.mp4}
N=$(basename "$H" .mp4); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
# The reel is 1080x1920 at 48 fps and slow to read, so small copies of it are made once and kept.
C=$O/reel-small; mkdir -p "$C"
if [ ! -f "$C/done" ]; then
  ffmpeg -v error -y -i "$R" -vf "fps=24,scale=-2:960" -c:v libx264 -crf 8 -preset veryfast -c:a copy "$C/960.mp4" &
  ffmpeg -v error -y -i "$R" -an -vf "fps=24,scale=352:-2" -c:v libx264 -crf 6 -preset veryfast "$C/reel-24.mp4" &
  wait; touch "$C/done"
fi
ln -s "$(cd "$C" && pwd)/reel-24.mp4" "$T/reel-24.mp4"
ffmpeg -v error -y -i "$C/960.mp4" -i "$H" -filter_complex "
[0:v]setsar=1[l];[1:v]fps=24,scale=-2:960:flags=lanczos,setsar=1,tpad=stop_mode=clone:stop_duration=30[r];
[l][r]hstack=shortest=1[v]" -map "[v]" -map 1:a -map 0:a -c:v libx264 -crf 16 -preset veryfast -pix_fmt yuv420p -c:a aac "$O/side-by-side-$N.mp4" &
strip() { # clip out seconds...
  local c=$1 o=$2 i=0; shift 2
  for t in "$@"; do ffmpeg -v error -y -ss "$t" -i "$c" -frames:v 1 -vf scale=214:380 "$(printf '%s/%s-%02d.png' "$T" "$o" $i)"; i=$((i + 1)); done
  ffmpeg -v error -y -framerate 1 -i "$T/$o-%02d.png" -vf "tile=${i}x1" -frames:v 1 "$T/$o.png"
}
times=(0.2 0.8 1.4 2.1 2.7 3.3 3.9 4.5 5.1 5.8 6.4 7.0)
strip "$C/960.mp4" rt "${times[@]}" & strip "$H" ht "${times[@]}" &
# shellcheck disable=SC2086
strip "$C/960.mp4" rb ${REEL_BEATS:-3.3 6.3 6.8 7.2 7.6 8.6 10.3 11.2} & strip "$H" hb ${H3_BEATS:-0.8 2.6 3.1 3.6 4.1 5.2 5.8 7.0} &
cuts() {
  local i=0 t
  for t in $(ffmpeg -hide_banner -i "$H" -vf "select='gt(scene,0.2)',showinfo" -an -f null - 2>&1 | sed -n 's/.*pts_time:\([0-9.]*\).*/\1/p'); do
    ffmpeg -v error -y -ss "$(awk -v t="$t" 'BEGIN{print t-0.27}')" -t 0.51 -i "$H" -vf "fps=12,scale=214:380,tile=6x1" -frames:v 1 "$T/cut-$i.png"; i=$((i + 1))
  done
  echo "$i cuts in $N"
  [ $i = 0 ] || ffmpeg -v error -y -framerate 1 -i "$T/cut-%d.png" -vf "tile=1x$i" -frames:v 1 "$O/sheet-cuts-$N.png"
}
cuts &
ffmpeg -v error -y -i "$H" -an -vf "fps=8,scale=130:-2,tile=15x4" -frames:v 1 "$O/sheet-shots-$N.png" &
ffmpeg -v error -y -i "$H" -an -vf "fps=24,scale=352:-2" -c:v libx264 -crf 6 -preset veryfast "$T/$N-24.mp4" &
wait
ffmpeg -v error -y -i "$T/rt.png" -i "$T/ht.png" -filter_complex vstack "$O/sheet-time-$N.png"
ffmpeg -v error -y -i "$T/rb.png" -i "$T/hb.png" -filter_complex vstack "$O/sheet-beat-$N.png"
bash "$HERE/measure.sh" "$T/reel-24.mp4" "$T/$N-24.mp4"
# Without the frames at cuts, which say nothing about smoothness and would tip the pulse to one side.
# unevenness: how far each frame's change is from the middle of its two neighbours', over the mean change; 0 is even.
for k in reel "$N"; do for z in "whole:" "top strip:crop=iw:trunc(ih*0.12/2)*2:0:0,"; do
  ffmpeg -v error -i "$T/$k-24.mp4" -vf "${z#*:}signalstats,metadata=print:key=lavfi.signalstats.YDIF:file=-" -f null - | sed -n 's/.*YDIF=//p' > "$T/$k-${z%%:*}"
done; done
for k in reel "$N"; do
  cut=$(ffmpeg -hide_banner -i "$T/$k-24.mp4" -vf "select='gt(scene,0.2)',showinfo" -f null - 2>&1 | sed -n 's/.*pts_time:\([0-9.]*\).*/\1/p' | awk '{printf " %d ", $1*24+1.5}')
  for z in whole "top strip"; do
    awk -v cut="$cut" '{v[NR]=$1} END{for(i=2;i<=NR;i++) if(!index(cut," " i " ")){print v[i], i; } }' "$T/$k-$z" > "$T/x"
    awk '{v[$2]=$1; s+=$1; n++; if($2%2){o+=$1;p++}else{e+=$1;q++}} END{e/=q;o/=p; for(i in v) if((i-1 in v)&&(i+1 in v)){d=v[i]-(v[i-1]+v[i+1])/2; u+=(d<0?-d:d); m++}
      printf "pulse %.2f, unevenness %.2f, mean %.2f", (e>o?e/o:o/e), u/m/(s/n), s/n}' "$T/x" > "$T/p"
    command cut -d' ' -f1 "$T/x" | sort -n | awk -v k="$k $z, cuts out: $(cat "$T/p")" '{a[NR]=$1} END{printf "%s, median %.2f, 95th percentile %.2f, most %.2f\n", k, a[int((NR+1)/2)], a[int(NR*.95)], a[NR]}'
  done
done
