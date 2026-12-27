#!/bin/bash
# Reads two renders of ONE film, captions on and off, frame by frame: the words are drawn in
# the first and nowhere in the second, and nothing else about the film is different.
#   scripts/check-captions.sh <on.mp4> <off.mp4> "<what the film says>"
set -euo pipefail
ON=$(realpath "$1"); OFF=$(realpath "$2"); SAID=$(tr 'A-Z' 'a-z' <<< "$3" | tr -cs 'a-z' '\n' | awk 'length>3' | sort -u)
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
bad=0; say() { if [ "$1" = 1 ]; then echo "ok    $2"; else echo "FAIL  $2"; bad=1; fi; }
yes() { awk "BEGIN{print ($1)?1:0}"; }
echo "on     $ON"; echo "off    $OFF"
# Two frames a second, doubled and grey: how no-text.ts prepares a photo for tesseract.
read_words() { # <film> <name>: per frame, the film's own words that can be read in it
  mkdir "$W/$2"; ffmpeg -v error -i "$1" -vf "fps=2,scale=iw*2:ih*2:flags=lanczos,format=gray" "$W/$2/%04d.png"
  ls "$W/$2"/*.png | OMP_THREAD_LIMIT=1 xargs -P 4 -I{} sh -c 'tesseract "$1" "$1" --psm 11 >/dev/null 2>&1' _ {}
  for t in "$W/$2"/*.txt; do tr 'A-Z' 'a-z' < "$t" | tr -cs 'a-z' '\n' | sort -u | comm -12 - <(echo "$SAID") | tr '\n' ' '; echo; done > "$W/$2.read"
}
read_words "$ON" on & read_words "$OFF" off & wait
n=$(wc -l < "$W/on.read" | tr -d ' '); on=$(grep -c '[a-z]' "$W/on.read" || true); off=$(grep -c '[a-z]' "$W/off.read" || true)
say "$(yes "$on >= $n * 0.3")" "captions on: its words are read in $on of $n frames ($(tr ' ' '\n' < "$W/on.read" | grep . | sort -u | head -8 | paste -sd' ' -))"
say "$(yes "$n > 0 && $off == 0")" "captions off: its words are read in $off of $n frames"
# Where the words are not: the top 40 % of the picture, every frame.
top=$(ffmpeg -i "$ON" -i "$OFF" -lavfi "[0:v]crop=iw:floor(ih*0.2)*2:0:0[a];[1:v]crop=iw:floor(ih*0.2)*2:0:0[b];[a][b]ssim" -f null - 2>&1 | sed -n 's/.*All:\([0-9.]*\).*/\1/p' | tail -1)
all=$(ffmpeg -i "$ON" -i "$OFF" -lavfi ssim -f null - 2>&1 | sed -n 's/.*All:\([0-9.]*\).*/\1/p' | tail -1)
say "$(yes "$top >= 0.98")" "the picture above them is the same: SSIM $top (whole frame $all)"
a=$(ffmpeg -v error -i "$ON" -map 0:a -f md5 -); b=$(ffmpeg -v error -i "$OFF" -map 0:a -f md5 -)
say "$([ "$a" = "$b" ] && echo 1 || echo 0)" "the sound is the same, sample for sample"
len() { ffprobe -v error -show_entries format=duration -of csv=p=0 "$1"; }
say "$([ "$(len "$ON")" = "$(len "$OFF")" ] && echo 1 || echo 0)" "the length is the same: $(len "$ON") s"
[ $bad = 0 ] && echo PASS || { echo FAILED; exit 1; }
