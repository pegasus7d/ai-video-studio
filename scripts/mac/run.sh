#!/bin/bash
# The last backend: runs one H3 job here (../gpu.sh has the contract). Exit 75 when this Mac lacks something for it.
#
#   scripts/mac/run.sh <job-dir> <out-dir>
#
# It downloads nothing: H3's weights are 30 GB. To have them: mkdir -p models/minimax-h3 && cd models/minimax-h3 &&
# bash ../../scripts/h3/prepare.sh. AVS_H3_DIR is the folder that holds m/; AVS_SDCPP_BIN is the sd-cli.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
JOB=$(cd "$1" && pwd)
mkdir -p "$2"; OUT=$(cd "$2" && pwd); export OUT
BIN=${AVS_SDCPP_BIN:-$ROOT/vendor/stable-diffusion.cpp/build/bin/sd-cli}
M=${AVS_H3_DIR:-$ROOT/models/minimax-h3}/m
WANT="qwen3vl_32b_minimax_h3-Q2_K_M.gguf minimax_h3_video_vae_fp16.safetensors minimax_h3_audio_vae_fp32.safetensors"
if [ "$(cat "$JOB/in/model" 2>/dev/null || echo turbo)" = flash ]; then WANT="$WANT minimax_h3_ref2va_hyperflow_flash_14b-Q4_K_M.gguf"
else WANT="$WANT minimax_h3_ref2va_pruned-Q4_K_M.gguf minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors"; fi
[ -x "$BIN" ] || { echo "the Mac cannot: no sd-cli at $BIN (scripts/build-sdcpp.sh)" >&2; exit 75; }
for f in $WANT; do [ -f "$M/$f" ] || { echo "the Mac cannot: no $M/$f (scripts/mac/run.sh says how)" >&2; exit 75; }; done
WORK=$(mktemp -d)
LOCK=${AVS_HEAVY_LOCK:-$HOME/Lab/avs-wt/.heavy-lock} HELD='' PID=''
cleanup() {
  [ -z "$PID" ] || { pkill -P "$PID"; kill "$PID"; } 2>/dev/null || true
  rm -rf "$WORK"
  [ -z "$HELD" ] || rmdir "$LOCK"
}
trap cleanup EXIT
trap 'exit 143' TERM; trap 'exit 130' INT; trap 'exit 129' HUP
if [ -d "$(dirname "$LOCK")" ]; then until mkdir "$LOCK" 2>/dev/null; do sleep 5; done; HELD=1; fi   # one heavy job on this Mac
cp -R "$JOB/." "$WORK/"
mkdir -p "$WORK/bin"; ln -s "$BIN" "$WORK/bin/sd-cli"; ln -s "$M" "$WORK/m"
cd "$WORK"
bash run.sh & PID=$!
CODE=0; wait $PID || CODE=$?
PID=''
exit $CODE
