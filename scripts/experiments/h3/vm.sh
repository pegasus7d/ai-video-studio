#!/bin/bash
# The Colab VM's half of run.sh.   vm.sh setup | vm.sh paint <name> <W> <H> <frames>
set -euo pipefail
cd "${H3_ROOT:-/content/h3}"
COMMIT=f59e0ce23af831ceae58de19a8b96ef4ae48ed46   # stable-diffusion.cpp, master on 2026-12-27
G=https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9
C=https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e/vae
F=https://huggingface.co/VideoRebirthAI/hyperflow-h3-flash/resolve/6834923e1a9ca4d15a2349a622b6677bea1404cb/ref2va_gguf
T=https://huggingface.co/lightx2v/Minimax-h3-Turbo/resolve/ff0edf44b7a96e1b1b4a0c84287dfe9f6a7d133e
fetch() { # url sha256
  local f; f=m/$(basename "$1")
  [ ! -f "$f" ] || return 0
  curl -sSfL --retry 5 -C - -o "$f.part" "$1"
  echo "$2  $f.part" | sha256sum -c --quiet
  mv "$f.part" "$f"; echo "$(basename "$f") here after $SECONDS s"
}
setup() {
  nvidia-smi --query-gpu=name,memory.total,compute_cap --format=csv; nproc; free -g | sed -n 2p; df -h . | tail -1
  mkdir -p m bin
  local pids=()
  fetch $G/minimax_h3_ref2va_pruned-Q4_K_M.gguf 9ca1aef9f4609a56c2c751484013e1b20fe352f892122e5ab0a428fb95a7956e & pids+=($!)
  fetch $G/qwen3vl_32b_minimax_h3-Q2_K_M.gguf a8ccadccd57ef34c838ffb8a7da8368bb554721b2760274a1d3b0df63960b997 & pids+=($!)
  fetch $C/minimax_h3_video_vae_fp16.safetensors 7c1f131492e7eddacaac9069a61b81bdd39de5cc96561e677c5eab1cdce5e522 & pids+=($!)
  fetch $C/minimax_h3_audio_vae_fp32.safetensors 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48 & pids+=($!)
  fetch $T/minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors e56863a7524e0300729cbb7b64cc8b548d90698c1abbf7d83898b0122fbe1e81 & pids+=($!)
  fetch $F/minimax_h3_ref2va_hyperflow_flash_14b-Q4_K_M.gguf a6b3018230cfcc35c552d7c2b2c5533fe37067f03f413ce7f9ddf7fcdea6ec2d & pids+=($!)
  if [ ! -x bin/sd-cli ] && ls in/sd.tgz.* > /dev/null 2>&1; then # the build in models/colab, sent by run.sh; it needs a T4
    cat in/sd.tgz.* | tar xz && bin/sd-cli --version || rm -f bin/sd-cli
  fi
  if [ ! -x bin/sd-cli ]; then
    local arch; arch=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d .)
    rm -rf sd; git init -q sd
    ( cd sd
      git fetch -q --depth 1 https://github.com/leejet/stable-diffusion.cpp $COMMIT && git checkout -q FETCH_HEAD
      git submodule update -q --init --recursive --depth 1
      cmake -B build -DSD_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES="$arch" -DCMAKE_BUILD_TYPE=Release
      cmake --build build -j"$(nproc)" --target sd-cli ) > build.log 2>&1 || { tail -40 build.log; exit 1; }
    cp sd/build/bin/sd-cli bin/
    tar czf "sdcpp-cuda-$arch.tgz" bin/sd-cli
    echo "sd-cli built after $SECONDS s"
  fi
  bin/sd-cli --version
  for p in "${pids[@]}"; do wait "$p"; done
  echo "setup $SECONDS s"
}
paint() {
  local n=$1 smi code=0 prompt how=(--steps "${STEPS:-20}")
  prompt=$(cat "in/${PROMPT:-prompt-v2.txt}")
  local pics=() f # PICS: names in in/, in the prompt's <Picture N> order
  for f in ${PICS:-sheet-juno.png sheet-pim.png splash-reference.png}; do pics+=(-r "in/$f"); done
  local dit=minimax_h3_ref2va_pruned-Q4_K_M.gguf
  if [ -n "${BLOCKOUT:-}" ]; then
    prompt=$(cat "in/prompt-$BLOCKOUT.txt")
    [ -d "in/$BLOCKOUT" ] || tar xzf "in/$BLOCKOUT.tgz" -C in
  fi
  if [ -n "${FLASH:-}" ]; then # the 14B cut of H3, with its own 6-step schedule
    dit=minimax_h3_ref2va_hyperflow_flash_14b-Q4_K_M.gguf how=(--sigmas hyperflow-h3-flash-6)
  elif [ -n "${TURBO:-}" ]; then # 8 steps on the even grid at shift 6 (audio 3), as lightx2v gives for its 768p LoRAs
    prompt="$prompt <lora:minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16:1>"
    how=(--lora-model-dir m --flow-shift 6 --sigmas 1,0.976744,0.947368,0.909091,0.857143,0.782609,0.666667,0.461538,0)
  fi
  nvidia-smi --query-gpu=memory.used,utilization.gpu --format=csv,noheader,nounits -l 1 > "$n.vram" & smi=$!
  # 20 Euler steps is what sd.cpp's own H3 reference template uses; the CLI pages name no number.
  "${BIN:-bin/sd-cli}" -M vid_gen --diffusion-model m/$dit \
    --vae m/minimax_h3_video_vae_fp16.safetensors --audio-vae m/minimax_h3_audio_vae_fp32.safetensors \
    --llm m/qwen3vl_32b_minimax_h3-Q2_K_M.gguf -p "$prompt" \
    "${pics[@]}" ${BLOCKOUT:+--ref-video in/$BLOCKOUT} ${AUDIO:+--ref-audio in/$AUDIO} \
    --cfg-scale 1.0 --sampling-method euler "${how[@]}" -W "$2" -H "$3" --fps 24 --video-frames "$4" \
    --seed 42 --rng cpu --offload-to-cpu -v -o "$n.avi" ${EXTRA:-} > "$n.log" 2>&1 || code=$?
  kill $smi
  [ $code = 0 ] || { tail -c 3000 "$n.log"; exit $code; }
  echo "$n: $SECONDS s, peak VRAM $(sort -n "$n.vram" | tail -1 | cut -d, -f1) MiB"
  ffmpeg -v error -y -i "$n.avi" -c:v libx264 -crf 12 -pix_fmt yuv420p -c:a aac -b:a 192k "$n.mp4"
}
"$@"
