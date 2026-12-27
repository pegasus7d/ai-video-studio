#!/bin/bash
# The Hindi voices that show feeling (ADR 0053): Libra-TTS, 1 GB, into models/voices.
# Everything is at a pinned version, so a character sounds the same after a new install. What is there is kept.
set -euo pipefail
DIR=${1:-models/voices}
LIBRA_CODE=b5db690a9158d5e83e5f61b359682842f382c0d5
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
code ekambrar100/Libra-TTS "$LIBRA_CODE" libra
echo "the voices are in $DIR"
