#!/bin/bash
# Joins two clips with the real pipeline and checks the FILE: that the pictures in it are the
# clips' own, in order, and that both are heard. A length and a green test say neither.
#   scripts/check-join.sh <clip1> <clip2>              renders the join: about a minute, so take the heavy lock
#   scripts/check-join.sh <clip1> <clip2> <film.mp4>   checks a film already made, such as the chat's
#   LEN2=5 AT=2: clip2 was trimmed to 5 s; compare it at 2 s
set -euo pipefail
cd "$(dirname "$0")/.."
A=$(realpath "$1"); B=$(realpath "$2"); MIN=0.85; AT=${AT:-5}
echo "clip1  $A  $(shasum -a 256 "$A" | cut -c1-12)"
echo "clip2  $B  $(shasum -a 256 "$B" | cut -c1-12)"
if [ $# -ge 3 ]; then [ -f "$3" ] || { echo "FAIL no such film: '$3'"; exit 1; }; OUT=$(realpath "$3"); else
  W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
  mkdir -p "$W/f/video"; ln -s "$A" "$W/f/video/1.${A##*.}"; ln -s "$B" "$W/f/video/2.${B##*.}"
  printf '1.%s\n2.%s\n' "${A##*.}" "${B##*.}" > "$W/f/video/order.txt"
  echo '{"clips":[{"op":"transition","into":"clip-0001","kind":"crossfade","ms":500}]}' > "$W/edits.json"
  RUN="run_checkjoin_$(date +%s)"
  bun run src/cli/index.ts run "$W/f" --profile footage --format auto --edits "$W/edits.json" --project "$RUN" --run-id "$RUN" > "$W/log" 2>&1 || { tail -20 "$W/log"; exit 1; }
  OUT=$(find "artifacts/$RUN/render" -name '*.mp4' | head -1); [ -n "$OUT" ] || { echo "FAIL no film"; tail "$W/log"; exit 1; }
  OUT=$PWD/$OUT
fi
echo "film   $OUT"
bad=0; say() { if [ "$1" = 1 ]; then echo "ok    $2"; else echo "FAIL  $2"; bad=1; fi; }
yes() { awk "BEGIN{print ($1)?1:0}"; }
len() { ffprobe -v error -select_streams "$2" -show_entries stream=duration -of csv=p=0 "$1" | head -1; }
size() { ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 "$1" | head -1; }
D1=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$A"); D2=${LEN2:-$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$B")}
at() { awk "BEGIN{printf \"%.3f\", $1}"; }
# ssim <film time> <clip> <clip time>: the film cut to where the clip is drawn (whole, centred), at the clip's own size.
ssim() {
  IFS=, read -r w h <<< "$(size "$2")"
  ffmpeg -hide_banner -nostdin -ss "$1" -i "$OUT" -ss "$3" -i "$2" -frames:v 1 -filter_complex \
    "[0:v]crop='min(iw,ih*$w/$h)':'min(ih,iw*$h/$w)',scale=$w:$h,format=yuv420p,setpts=0[a];[1:v]format=yuv420p,setpts=0[b];[a][b]ssim" -f null - 2>&1 | sed -n 's/.*SSIM.*All:\([0-9.]*\).*/\1/p'
}
V=$(len "$OUT" v:0); OVER=$(at "$D1+$D2-$V"); T2=$(at "$D1-$OVER+$AT")
s1=$(ssim 1 "$A" 1); say "$(yes "$s1>=$MIN")" "film at 1 s is clip1 at 1 s: SSIM $s1 (>= $MIN)"
s2=$(ssim "$T2" "$B" "$AT"); say "$(yes "$s2>=$MIN")" "film at $T2 s is clip2 at $AT s: SSIM $s2 (>= $MIN)"
# The measure itself: the wrong clip must fail it.
x1=$(ssim 1 "$B" 1); x2=$(ssim "$T2" "$A" "$AT"); say "$(yes "$x1<$MIN && $x2<$MIN")" "and is not the other clip: SSIM $x1, $x2 (< $MIN)"
# Halfway through a crossfade the film is half of each clip AS IT IS THEN; held is the last frame of clip1, which it used to be.
if [ "$(yes "$OVER>0.15")" = 1 ]; then
  mix() { # mix <time in clip1>: SSIM of the film's middle against the two clips blended
    IFS=, read -r w h <<< "$(size "$OUT")"
    fit="scale=$w:$h:force_original_aspect_ratio=decrease,pad=$w:$h:-1:-1,setsar=1,format=yuv420p,crop=iw*0.5:ih*0.3,setpts=0"
    ffmpeg -hide_banner -nostdin -ss "$(at "$D1-$OVER/2")" -i "$OUT" -ss "$1" -i "$A" -ss "$(at "$OVER/2")" -i "$B" -frames:v 1 -filter_complex \
      "[0:v]$fit[f];[1:v]$fit[a];[2:v]$fit[b];[a][b]blend=all_mode=average[m];[f][m]ssim" -f null - 2>&1 | sed -n 's/.*SSIM.*All:\([0-9.]*\).*/\1/p'
  }
  m=$(mix "$(at "$D1-$OVER/2")"); held=$(mix "$(at "$D1-0.06")")
  say "$(yes "$m>=$MIN && $m>=$held")" "mid-fade both clips are moving: SSIM $m with both as they are then ($held with clip1 held still)"
  dip=$(ffmpeg -hide_banner -nostdin -nostats -ss "$(at "$D1-$OVER")" -t "$OVER" -i "$OUT" -vn -af volumedetect -f null - 2>&1 | sed -n 's/.*mean_volume: \(.*\) dB/\1/p')
  say "$(yes "$dip>-45")" "no hole in the sound across the fade: $dip dB mean over $OVER s"
fi
v=$V; a=$(len "$OUT" a:0); say "$(yes "${a:-0}>0 && ($v-${a:-0})^2<0.01")" "sound runs as long as the picture: $a s, $v s (clips: $(at "$D1+$D2") s, $OVER s of it together)"
lufs() { ffmpeg -hide_banner -nostdin -nostats -ss "$2" -t "$3" -i "$1" -vn -af ebur128=framelog=quiet -f null - 2>&1 | awk '/^ +I:/{print $2}' | tail -1; }
l1=$(lufs "$OUT" 0 "$(at "$D1-$OVER")"); l2=$(lufs "$OUT" "$D1" "$D2")
say "$(yes "$l1>-60")" "clip1 is heard: $l1 LUFS in the film, $(lufs "$A" 0 "$D1") in its file"
say "$(yes "$l2>-60")" "clip2 is heard: $l2 LUFS in the film, $(lufs "$B" 0 "$D2") in its file"
echo "loudness between the two clips: $(awk -v a="$l1" -v b="$l2" 'BEGIN{d=a-b; printf "%.1f", (d<0)?-d:d}') LU apart"
[ "$bad" = 0 ] && echo "PASS" || { echo "FAILED"; exit 1; }
