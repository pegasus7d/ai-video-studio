#!/bin/bash
# MiniMax H3 on a paid Colab GPU: one A/B against our own reel (docs/experiments.md, "MiniMax H3").
#
#   run.sh new [A100|L4|T4] [--high-mem]          starts the session `h3` and sends the inputs
#   run.sh send                               sends the inputs and vm.sh again
#   run.sh job setup                          builds sd-cli and fetches the weights (42 GB, onto the VM)
#   run.sh job paint preview 352 608 175      a frame count is 17k+5, a side a multiple of 32
#       TURBO=1 the 8-step LoRA, FLASH=1 the 14B cut in 6 steps, else STEPS=20; BLOCKOUT=1 follows our Blender clips
#   run.sh get <file>...                      into $OUT
#   run.sh stop
#
# A job runs detached on the VM, so a lost connection does not end it; `run.sh wait` goes on watching.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
S=h3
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
    bash "$HERE/blockout.sh" "$TMP/blockout"; COPYFILE_DISABLE=1 tar czf "$TMP/blockout.tgz" -C "$TMP" blockout
    for f in "$IN"/sheet-juno.png "$IN"/sheet-pim.png "$IN"/splash-reference.png "$HERE"/prompt*.txt "$TMP/blockout.tgz"; do colab upload -s $S "$f" "/content/h3/in/$(basename "$f")"; done
    colab upload -s $S "$HERE/vm.sh" /content/h3/vm.sh ;;
  job)
    shift
    vm "cd /content/h3; rm -f job.code; STEPS='${STEPS:-}' TURBO='${TURBO:-}' FLASH='${FLASH:-}' BLOCKOUT='${BLOCKOUT:-}' BIN='${BIN:-}' EXTRA='${EXTRA:-}' nohup bash -c 'bash vm.sh $*; echo \$? > job.code' > job.out 2>&1 < /dev/null &"
    watch_job ;;
  wait) watch_job ;;
  get) shift; mkdir -p "$OUT"; for f in "$@"; do colab download -s $S "/content/h3/$f" "$OUT/$(basename "$f")"; done ;;
  stop) colab stop -s $S ;;
  *) sed -n 2,14p "$0"; exit 1 ;;
esac
