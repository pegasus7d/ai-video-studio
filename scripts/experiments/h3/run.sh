#!/bin/bash
# MiniMax H3 on a paid Colab GPU: one A/B against our own reel (docs/experiments.md, "MiniMax H3").
#
#   run.sh new [A100|L4|T4] [--high-mem]          starts the session `h3` and sends the inputs
#   run.sh send                               sends the inputs and vm.sh again
#   run.sh job setup                          unpacks or builds sd-cli and fetches the weights (42 GB, onto the VM)
#   run.sh job paint preview 352 608 175      a frame count is 17k+5, a side a multiple of 32
#       TURBO=1 the 8-step LoRA, FLASH=1 the 14B cut in 6 steps, else STEPS=20; BLOCKOUT=colour|depth follows our Blender clips
#       PROMPT=<file>, PICS='a.png b.png', AUDIO=<wav>: names in the VM's in/ (`run.sh put <file>...` sends them)
#   run.sh get <file>...                      into $OUT
#   run.sh stop
#
# A job runs detached on the VM, so a lost connection does not end it; `run.sh wait` goes on watching.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
S=h3
TGZ=${AVS_COLAB_TGZ:-$HOME/Lab/ai-video-studio/models/colab/sdcpp-cuda-t4.tgz}
IN=${IN:-$HOME/Lab/refs/evidence/jumper-2026-12-26}
OUT=${OUT:-$HOME/Lab/refs/evidence/h3-2026-12-27}
vm() { colab exec -s $S --timeout 60 --env CMD="$1" -f "$HERE/remote.py"; }
watch_job() {
  local said misses=0
  while :; do
    if said=$(vm 'cd /content/h3; cat job.out; [ -f job.code ] && echo "@done $(cat job.code)" || { tail -c 300 "$(ls -t *.log | head -1)" | tr "\r" "\n" | tail -2; }' 2>&1) && [[ $said == *"@exit "* ]]; then
      misses=0
    else misses=$((misses + 1)); [ $misses -lt 5 ] || { echo "$said" | tail -5; echo "the VM does not answer" >&2; exit 1; }; fi
    if [[ $said == *"@done "* ]]; then echo "$said"; [[ $said == *"@done 0"* ]]; return; fi
    sleep 20
  done
}
case ${1:-} in
  new | send)
    [ "$1" = send ] || colab new -s $S --gpu "${2:-A100}" ${3:-}
    vm 'mkdir -p /content/h3/in'
    TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
    for k in colour depth; do bash "$HERE/blockout.sh" "$TMP/$k" $k; COPYFILE_DISABLE=1 tar czf "$TMP/$k.tgz" -C "$TMP" $k; done
    for f in "$IN"/sheet-juno.png "$IN"/sheet-pim.png "$IN"/splash-reference.png "$HERE"/prompt*.txt "$TMP"/*.tgz; do colab upload -s $S "$f" "/content/h3/in/$(basename "$f")"; done
    colab upload -s $S "$HERE/vm.sh" /content/h3/vm.sh
    if [ "${2:-}" = T4 ] && [ -f "$TGZ" ]; then # in 4 MB parts: the CLI puts a whole file into one request
      tar cf - --exclude '*.a' "@$TGZ" | gzip -n | split -b 4m - "$TMP/sd.tgz."
      export S
      find "$TMP" -name 'sd.tgz.*' -print0 | xargs -0 -P 3 -I{} bash -c 'for _ in 1 2 3; do colab upload -s $S "$1" "/content/h3/in/$(basename "$1")" && exit; sleep 2; done; exit 1' _ {}
    fi ;;
  job)
    shift
    vm "cd /content/h3; rm -f job.code; STEPS='${STEPS:-}' TURBO='${TURBO:-}' FLASH='${FLASH:-}' BLOCKOUT='${BLOCKOUT:-}' BIN='${BIN:-}' PROMPT='${PROMPT:-}' AUDIO='${AUDIO:-}' PICS='${PICS:-}' EXTRA='${EXTRA:-}' nohup bash -c 'bash vm.sh $*; echo \$? > job.code' > job.out 2>&1 < /dev/null &"
    watch_job ;;
  wait) watch_job ;;
  put) shift; for f in "$@"; do colab upload -s $S "$f" "/content/h3/in/$(basename "$f")"; done ;;
  get) shift; mkdir -p "$OUT"; for f in "$@"; do colab download -s $S "/content/h3/$f" "$OUT/$(basename "$f")"; done ;;
  stop) colab stop -s $S ;;
  *) sed -n 2,15p "$0"; exit 1 ;;
esac
