#!/bin/bash
# One H3 shot, by the commands of scripts/experiments/h3 (docs/experiments.md). in/model picks between them:
#   turbo   the full model with lightx2v's 8-step LoRA, at the schedule that LoRA was made for; the engine (ADR 0043)
#   flash   HyperFlow's 14B cut, with its own 6 steps
# With in/from (h3.sh), turbo goes on from those frames by continue.dgl: sd-cli's own flags take a start or references, not both.
set -euo pipefail
read -r W H N < in/size || [ -n "$N" ]   # read says 1 when the line has no newline at its end
PROMPT=$(cat in/prompt.txt)
case $(cat in/model 2>/dev/null || echo turbo) in
  turbo)
    DIT=minimax_h3_ref2va_pruned-Q4_K_M.gguf
    PROMPT="$PROMPT <lora:minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16:1>"
    HOW=(--lora-model-dir m --flow-shift 6 --sigmas 1,0.976744,0.947368,0.909091,0.857143,0.782609,0.666667,0.461538,0) ;;
  flash) DIT=minimax_h3_ref2va_hyperflow_flash_14b-Q4_K_M.gguf HOW=(--sigmas hyperflow-h3-flash-6) ;;
  *) echo "in/model is turbo or flash" >&2; exit 1 ;;
esac
REFS=()
for F in $(ls in/ref-*.png | sort -V); do REFS+=(-r "$F"); done
[ ! -f in/voice.wav ] || REFS+=(--ref-audio in/voice.wav)
SMI=
if command -v nvidia-smi >/dev/null; then
  nvidia-smi --query-gpu=memory.used,utilization.gpu --format=csv,noheader,nounits -l 1 > "$OUT/out.vram" & SMI=$!
fi
if [ -d in/from ]; then
  LIST=$(printf ', "%s"' $(ls in/ref-*.png | sort -V))
  HOW=(-M dgl --script continue.dgl --dgl-input prompt="$(cat in/prompt.txt)" --dgl-arg "image_paths=[${LIST#, }]"
    --dgl-arg width="$W" --dgl-arg height="$H" --dgl-arg frames="$N" --dgl-arg seed="$(cat in/seed 2>/dev/null || echo 42)" -v)
else
  HOW=(-M vid_gen --diffusion-model "m/$DIT"
    --vae m/minimax_h3_video_vae_fp16.safetensors --audio-vae m/minimax_h3_audio_vae_fp32.safetensors
    --llm m/qwen3vl_32b_minimax_h3-Q2_K_M.gguf -p "$PROMPT" "${REFS[@]}"
    --cfg-scale 1.0 --sampling-method euler "${HOW[@]}" -W "$W" -H "$H" --fps 24 --video-frames "$N"
    --seed "$(cat in/seed 2>/dev/null || echo 42)" --rng cpu --offload-to-cpu -v -o out.avi)
fi
CODE=0
bin/sd-cli "${HOW[@]}" > "$OUT/out.log" 2>&1 || CODE=$?
[ -z "$SMI" ] || kill $SMI 2>/dev/null || true
[ $CODE = 0 ] || { tail -c 3000 "$OUT/out.log" >&2; exit $CODE; }
echo "sd-cli $SECONDS s$([ -z "$SMI" ] || echo ", peak VRAM $(sort -n "$OUT/out.vram" | tail -1 | cut -d, -f1) MiB")"
ffmpeg -v error -y -i out.avi -c:v libx264 -crf 12 -pix_fmt yuv420p -c:a aac -b:a 192k "$OUT/out.mp4"
if [ -d in/from ]; then   # the pinned frames are the clip's own; pinned.mp4 keeps them, to check the seam by
  P=$(ls in/from | wc -l | tr -d " ")
  mv "$OUT/out.mp4" "$OUT/pinned.mp4"
  ffmpeg -v error -y -i out.avi -vf "trim=start_frame=$P,setpts=PTS-STARTPTS" -af "atrim=start=$(awk "BEGIN{print $P/24}"),asetpts=PTS-STARTPTS" \
    -c:v libx264 -crf 12 -pix_fmt yuv420p -c:a aac -b:a 192k "$OUT/out.mp4"
fi
