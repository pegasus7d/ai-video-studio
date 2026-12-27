#!/bin/bash
# The Hindi voices that show feeling (ADR 0053): Libra-TTS, ZONOS3-Mini and VoxCPM2, 5.2 GB, into models/voices.
# Everything is at a pinned version, so a character sounds the same after a new install. What is there is kept.
set -euo pipefail
DIR=${1:-models/voices}
PY=sidecars/.venv/bin/python
LIBRA_CODE=b5db690a9158d5e83e5f61b359682842f382c0d5
ZONOS_CODE=9d9dfaae33f8b8303f22966e7b047fb976f261b2
[ -x "$PY" ] || { echo "run \`bun run sidecar:install\` first" >&2; exit 1; }
mkdir -p "$DIR/src"

weights() { # repo, revision, folder, files...
  local repo=$1 at=$2 to=$3; shift 3
  uvx --from huggingface_hub hf download "$repo" "$@" --revision "$at" --local-dir "$DIR/$to"
}
code() { # github repo, commit, folder
  [ -d "$DIR/src/$3" ] && return
  local tmp; tmp=$(mktemp -d)
  curl -fsSL "https://codeload.github.com/$1/tar.gz/$2" -o "$tmp/code.tar.gz"
  mkdir "$tmp/out" && tar -xzf "$tmp/code.tar.gz" -C "$tmp/out" --strip-components 1
  mv "$tmp/out" "$DIR/src/$3"
}
weights Ekam/Libra-TTS a29b9e64155bffd08966f180502ca412cb358c92 libra
weights Zyphra/ZONOS3-Mini 8843977b1f3340c2bd8d7082692809ad5189e33c zonos3 tokenizer.json README.md \
  gguf/backbone-ptq.gguf gguf/spk-encoder.gguf gguf/steer.gguf gguf/zac-keep2.gguf
weights mlx-community/VoxCPM2-8bit d52725898a0675703f7f9ddc5a4d1a3cdbb99032 voxcpm2
code ekambrar100/Libra-TTS "$LIBRA_CODE" libra
code Zyphra/ZONOS3-Mini "$ZONOS_CODE" zonos3
# Beside the sidecars' own packages, not among them: only ZONOS3 needs these.
[ -d "$DIR/packages" ] || uv pip install --python "$PY" --target "$DIR/packages" --no-deps \
  annotated-doc==0.0.7 antlr4-python3-runtime==4.9.3 fastapi==0.169.0 gguf==0.19.0 lmdb==3.0.0 omegaconf==2.4.0 \
  pyyaml==6.0.5 starlette==1.11.2 zyphra-textnorm==0.3.2
echo "the voices are in $DIR"
