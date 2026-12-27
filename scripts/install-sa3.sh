#!/bin/bash
# Installs Stable Audio 3 medium for sound effects the library does not have (ADR 0055): its own venv, Stability's MLX
# code at a pinned commit (MIT) and the weights at a pinned revision (5.2 GB, checked; a download that broke off goes on).
# The weights are under the Stability AI Community License: register at https://stability.ai/community-license before
# selling what they make. AVS_SA3_MODEL names a folder that has the weights already.
set -euo pipefail
cd "$(dirname "$0")/.."
CODE=vendor/stable-audio-3 COMMIT=4007b6f2987bcb760626c2b4ae3e3541753984e9
MODEL=${AVS_SA3_MODEL:-models/stable-audio-3}
FROM=https://huggingface.co/stabilityai/stable-audio-3-optimized/resolve/30cb2644da54bfa63275d1bc7f1fa67fc718680f

uv venv -q --allow-existing sidecars/.venv-sa3 --python 3.12
uv pip install -q --python sidecars/.venv-sa3 --no-deps -r sidecars/requirements-sa3.txt

[ -d "$CODE/.git" ] || { git init -q "$CODE"; git -C "$CODE" remote add origin https://github.com/Stability-AI/stable-audio-3; }
[ "$(git -C "$CODE" rev-parse -q --verify HEAD 2>/dev/null)" = "$COMMIT" ] || { git -C "$CODE" fetch -q --depth 1 origin "$COMMIT"; git -C "$CODE" checkout -q --detach "$COMMIT"; }

mkdir -p "$MODEL/MLX"
fetch() { # <sha256> <file>: plain HTTP, because Hugging Face's own downloader keeps nothing when it is stopped
  [ -f "$MODEL/$2" ] && return
  for _ in 1 2 3 4 5; do curl -fL --retry 3 -C - --connect-timeout 15 --speed-limit 20000 --speed-time 30 -o "$MODEL/$2.part" "$FROM/$2" && break; done
  echo "$1  $MODEL/$2.part" | shasum -a 256 -c - && mv "$MODEL/$2.part" "$MODEL/$2"
}
fetch f9e5647ea3225818657d47d47ae4b34afa29c0568206ca89566c1a758944a38e MLX/dit_medium_f16.npz
fetch 84924be2122d3a20fce443f40b782d9cd88e8e73707476326003ac47659a2287 MLX/same_l_decoder_f32.npz
fetch 8deb20489f36d9aec539f26c9c67321f99bc5fe300d470435ed6e76be4f16bbd MLX/t5gemma_f16.npz
for f in LICENSE.md LICENSE_GEMMA.md NOTICE; do [ -f "$MODEL/$f" ] || curl -fsSL -o "$MODEL/$f" "$FROM/$f"; done
echo "Stable Audio 3 is ready ($MODEL)"
