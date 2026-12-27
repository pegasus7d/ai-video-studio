#!/bin/bash
# H3's weights into m/, each pinned by revision and sha256: about 30 GB. Only the shot's own model is fetched, and nothing twice.
set -euo pipefail
G=https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9
C=https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/vae
T=https://huggingface.co/lightx2v/Minimax-h3-Turbo/resolve/ff0edf44b7a96e1b1b4a0c84287dfe9f6a7d133e
F=https://huggingface.co/VideoRebirthAI/hyperflow-h3-flash/resolve/6834923e1a9ca4d15a2349a622b6677bea1404cb/ref2va_gguf
MODEL=$(cat in/model 2>/dev/null || echo turbo)
mkdir -p m
SHA=sha256sum   # half the time of shasum; the Mac's own knows no --quiet
echo "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  /dev/null" | $SHA -c --quiet >/dev/null 2>&1 || SHA="shasum -a 256"
fetch() { # url sha256
  local f; f=m/$(basename "$1")
  [ ! -f "$f" ] || return 0
  curl -sSfL --retry 5 -C - -o "$f.part" "$1"
  local got=$SECONDS
  echo "$2  $f.part" | $SHA -c --quiet || { rm "$f.part"; return 1; }
  mv "$f.part" "$f"; echo "$(basename "$f") here after $SECONDS s, $((SECONDS - got)) of them the check"
}
PIDS=()
fetch $G/qwen3vl_32b_minimax_h3-Q2_K_M.gguf a8ccadccd57ef34c838ffb8a7da8368bb554721b2760274a1d3b0df63960b997 & PIDS+=($!)
fetch $C/minimax_h3_video_vae_fp16.safetensors 7c1f131492e7eddacaac9069a61b81bdd39de5cc96561e677c5eab1cdce5e522 & PIDS+=($!)
fetch $C/minimax_h3_audio_vae_fp32.safetensors 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48 & PIDS+=($!)
case $MODEL in
  turbo)
    fetch $G/minimax_h3_ref2va_pruned-Q4_K_M.gguf 9ca1aef9f4609a56c2c751484013e1b20fe352f892122e5ab0a428fb95a7956e & PIDS+=($!)
    fetch $T/minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors e56863a7524e0300729cbb7b64cc8b548d90698c1abbf7d83898b0122fbe1e81 & PIDS+=($!) ;;
  flash) fetch $F/minimax_h3_ref2va_hyperflow_flash_14b-Q4_K_M.gguf a6b3018230cfcc35c552d7c2b2c5533fe37067f03f413ce7f9ddf7fcdea6ec2d & PIDS+=($!) ;;
  *) echo "no H3 model $MODEL: turbo or flash" >&2; exit 1 ;;
esac
for P in "${PIDS[@]}"; do wait "$P"; done
echo "weights in $SECONDS s"
