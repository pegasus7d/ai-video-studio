#!/bin/bash
# Paints one shot, with its sound, with MiniMax H3 on the first GPU to be had (gpu.sh).
#
#   scripts/h3.sh <shot-dir> <out.mp4>
#
# The shot holds prompt.txt, the pictures as ref-1.png, ref-2.png... in the prompt's <Picture N> order, and `size`:
# "W H FRAMES", sides multiples of 32 and frames 17k+5, at 24 a second. timings.json and the log land beside the film.
# `voice.wav`, if it is there, is the line somebody says: the prompt's <Audio 1>.
# A file `model` holds turbo (the default: full H3 and its 8-step LoRA) or flash (HyperFlow).
# Exit 75: no GPU anywhere. The machine's half is h3/.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
die() { echo "$*" >&2; exit 1; }
[ $# = 2 ] || die "usage: h3.sh <shot-dir> <out.mp4>"
[ -s "$1/prompt.txt" ] && [ -f "$1/ref-1.png" ] && [ -f "$1/size" ] || die "$1 needs prompt.txt, ref-1.png and size"
W='' H='' N=''
read -r W H N < "$1/size" || true
[[ "$W $H $N" =~ ^[1-9][0-9]*\ [1-9][0-9]*\ [1-9][0-9]*$ ]] || die "size is W H FRAMES, not $(cat "$1/size")"
((W % 32 == 0 && H % 32 == 0 && N % 17 == 5)) || die "$W $H $N: sides are multiples of 32, and frames 17k+5"
MODEL=$(cat "$1/model" 2>/dev/null || echo turbo)
[[ $MODEL = turbo || $MODEL = flash ]] || die "model is turbo or flash, not $MODEL"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir "$TMP/job" "$TMP/job/in"
cp "$HERE"/h3/*.sh "$TMP/job/"
cp "$1/prompt.txt" "$1/size" "$1"/ref-*.png "$TMP/job/in/"
for f in model seed voice.wav; do [ ! -f "$1/$f" ] || cp "$1/$f" "$TMP/job/in/"; done
echo "$MODEL" > "$TMP/job/in/model"
"$HERE/gpu.sh" "$TMP/job" "$TMP/got"
mkdir -p "$(dirname "$2")"
for f in log vram; do [ ! -f "$TMP/got/out.$f" ] || cp "$TMP/got/out.$f" "${2%.mp4}.$f"; done
[ ! -f "$TMP/got/timings.json" ] || cp "$TMP/got/timings.json" "${2%.mp4}.json"
cp "$TMP/got/out.mp4" "$2"
