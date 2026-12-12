#!/bin/sh
# Fetches the image-to-video weights sdcpp/wan2.2-ti2v-5b-q4 reads (ADR 0029), each pinned by
# revision and sha256. ~7.1 GB: run it as a batch row, under the shared lock.
#
#   scripts/fetch-wan-gguf.sh [dir]                  dir defaults to models/wan2.2-ti2v-5b-gguf
#   WAN_GGUF_FROM=<dir> scripts/fetch-wan-gguf.sh    copy files already downloaded (same layout)
#
# A file already in place is only verified. Licences: Wan2.2-TI2V-5B GGUF and umt5-xxl GGUF
# Apache-2.0; taew2_2 MIT. The full Wan2.2 VAE is not fetched: the tiny decoder replaces it.
set -eu
DIR=${1:-models/wan2.2-ti2v-5b-gguf}
HF=https://huggingface.co

get() { # <path under DIR> <url> <sha256>
  f="$DIR/$1"
  mkdir -p "$(dirname "$f")"
  if [ ! -f "$f" ]; then
    if [ -n "${WAN_GGUF_FROM:-}" ]; then cp "$WAN_GGUF_FROM/$1" "$f.part"; else
    curl -fL --retry 3 --retry-delay 2 --connect-timeout 15 --speed-limit 50000 --speed-time 20 -C - -o "$f.part" "$2"; fi
    mv "$f.part" "$f"
  fi
  echo "$3  $f" | shasum -a 256 -c - || { echo "sha256 mismatch: $f — delete it and re-run" >&2; exit 1; }
}

get Wan2.2-TI2V-5B-Q4_K_M.gguf \
  "$HF/QuantStack/Wan2.2-TI2V-5B-GGUF/resolve/57437632ddd08bdcbd1508c866aa22e126ed51d2/Wan2.2-TI2V-5B-Q4_K_M.gguf" \
  95b19697b7f98e65b0a543640e9ca7b4dfec32e2a6e3731e8e10708be52655e2
get umt5/umt5-xxl-encoder-Q4_K_M.gguf \
  "$HF/city96/umt5-xxl-encoder-gguf/resolve/b535255bee98c2b0a59ea7c0ae2dcd0c6657b3b7/umt5-xxl-encoder-Q4_K_M.gguf" \
  17cf97a5bbbc60a646d6105b832b6f657ce904a8a1ad970e4b59df0c67584a40
get taew2_2.safetensors \
  "https://raw.githubusercontent.com/madebyollin/taehv/9055eee0391548d1787938d040a161cbe396bf98/safetensors/taew2_2.safetensors" \
  b84609b2a133d48434bd9636bfcb44bf05168dc436e2d3cecf26256faa1f5325
echo "image-to-video weights verified in $DIR"
