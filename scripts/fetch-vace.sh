#!/bin/sh
# Fetches the weights sdcpp/wan2.1-vace-1.3b-repaint reads (ADR 0039), each pinned by revision
# and sha256: ~4.4 GB. Its text encoder is Wan2.2's, from scripts/fetch-wan-gguf.sh.
#
#   scripts/fetch-vace.sh [dir]              dir defaults to models/wan2.1-vace-1.3b-gguf
#   VACE_FROM=<dir> scripts/fetch-vace.sh    copy files already downloaded (same layout)
#
# A file already in place is only verified. Licences: VACE Apache-2.0; taew2_1 MIT; the
# Self-Forcing LoRA: see sidecars/NOTICE.md.
set -eu
DIR=${1:-models/wan2.1-vace-1.3b-gguf}
HF=https://huggingface.co

get() { # <path under DIR> <url> <sha256>
  f="$DIR/$1"
  mkdir -p "$(dirname "$f")"
  if [ ! -f "$f" ]; then
    if [ -n "${VACE_FROM:-}" ]; then cp "$VACE_FROM/$1" "$f.part"; else
    curl -fL --retry 3 --retry-delay 2 --connect-timeout 15 --speed-limit 50000 --speed-time 20 -C - -o "$f.part" "$2"; fi
    mv "$f.part" "$f"
  fi
  echo "$3  $f" | shasum -a 256 -c - || { echo "sha256 mismatch: $f — delete it and re-run" >&2; exit 1; }
}

get loras/self_forcing_dmd_1_3B_r32.safetensors \
  "$HF/Kijai/WanVideo_comfy/resolve/8260d429d19fd7a72304cad059160b95d843913f/LoRAs/Wan2_1_self_forcing_1_3B/Wan2_1_self_forcing_dmd_1_3B_lora_rank_32_fp16.safetensors" \
  c873cfe2f60d77d6e7fb787ce3ba728e19fbb958f21bf5d5da0ddfe7c37649db
get taew2_1.safetensors \
  "https://raw.githubusercontent.com/madebyollin/taehv/9055eee0391548d1787938d040a161cbe396bf98/safetensors/taew2_1.safetensors" \
  04766eac0221b5390b985ae3fdcca652cbb4b1e8b82b28ea7ff89dfad1b1a93f
get wan2.1_vace_1.3B_fp16.safetensors \
  "$HF/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/ddc3310a3aea914622253a6ef0f14b114ef62f3d/split_files/diffusion_models/wan2.1_vace_1.3B_fp16.safetensors" \
  640ccc0577e6a5d4bb15cd91b11b699ef914fc55f126c5a1c544e152130784f2
echo "repaint weights verified in $DIR"
