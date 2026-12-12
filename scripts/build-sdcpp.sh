#!/bin/sh
# Installs stable-diffusion.cpp's sd-cli at the commit whose docs were read for ADR 0027
# (MIT; Wan2.2 TI2V-5B image-to-video from GGUF, docs/models/wan.md). Heavy: run it as the
# `i2v` batch row in docs/experiments.md, under the shared lock.
#
#   scripts/build-sdcpp.sh [dir]            the official release binary (48 MB, Metal, universal)
#   SDCPP_ZIP=<path> scripts/build-sdcpp.sh [dir]   the same release zip, already downloaded
#   scripts/build-sdcpp.sh --source [dir]   fallback: depth-1 source at the pinned commit, cmake -DSD_METAL=ON
#
# dir defaults to vendor/stable-diffusion.cpp. Either way the binary lands at
# <dir>/build/bin/sd-cli, where sdcpp/wan2.2-ti2v-5b-q4 looks by default; elsewhere,
# set AVS_SDCPP_BIN.
set -eu
COMMIT=571e42fb77d84edad7a454342fd0526980a1999f
TAG=master-1233-571e42f
ASSET=sd-master-571e42f-bin-Darwin-macOS-26.7.3-arm64.zip
SHA256=cd2447cb446d6b9039d870311719099669a9ac26631e2e68eb947ab2dc8d21df
SOURCE=0
[ "${1:-}" = "--source" ] && { SOURCE=1; shift; }
DIR=${1:-vendor/stable-diffusion.cpp}
BIN="$DIR/build/bin"

if [ "$SOURCE" = 0 ]; then
  mkdir -p "$BIN"
  if [ -n "${SDCPP_ZIP:-}" ]; then cp "$SDCPP_ZIP" "$DIR/$ASSET"; else
  curl -fL --retry 3 --retry-delay 2 --connect-timeout 15 --speed-limit 50000 --speed-time 20 -o "$DIR/$ASSET" "https://github.com/leejet/stable-diffusion.cpp/releases/download/$TAG/$ASSET"; fi
  echo "$SHA256  $DIR/$ASSET" | shasum -a 256 -c -
  # sd-cli finds libstable-diffusion.dylib through @executable_path; the licence texts ride along.
  unzip -oq "$DIR/$ASSET" -d "$BIN"
  rm "$DIR/$ASSET"
else
  # Depth 1: only the pinned tree. A full-history clone stalled on the owner's slow link.
  [ -d "$DIR/.git" ] || { git init -q "$DIR" && git -C "$DIR" remote add origin https://github.com/leejet/stable-diffusion.cpp; }
  git -C "$DIR" fetch --depth 1 origin "$COMMIT"
  git -C "$DIR" checkout -q --detach "$COMMIT"
  git -C "$DIR" submodule update --init --recursive --depth 1
  cmake -S "$DIR" -B "$DIR/build" -DSD_METAL=ON -DCMAKE_BUILD_TYPE=Release
  cmake --build "$DIR/build" --config Release -j "$(sysctl -n hw.perflevel0.physicalcpu 2>/dev/null || echo 4)"
fi
"$BIN/sd-cli" --version | grep -q "commit ${COMMIT%"${COMMIT#???????}"}" && echo "sd-cli at $BIN, commit $COMMIT"
