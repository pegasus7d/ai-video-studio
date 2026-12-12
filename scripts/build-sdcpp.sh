#!/bin/sh
# Builds stable-diffusion.cpp's sd-cli with Metal at the commit whose docs were read for
# ADR 0027 (MIT; Wan2.2 TI2V-5B image-to-video from GGUF, docs/models/wan.md). Heavy:
# run it as the `i2v` batch row in docs/experiments.md, under the shared lock.
#
#   scripts/build-sdcpp.sh [dir]     default vendor/stable-diffusion.cpp
#
# The binary lands at <dir>/build/bin/sd-cli, where sdcpp/wan2.2-ti2v-5b-q4 looks by
# default; elsewhere, set AVS_SDCPP_BIN.
set -eu
COMMIT=571e42fb77d84edad7a454342fd0526980a1999f
DIR=${1:-vendor/stable-diffusion.cpp}
[ -d "$DIR/.git" ] || git clone https://github.com/leejet/stable-diffusion.cpp "$DIR"
git -C "$DIR" fetch origin "$COMMIT"
git -C "$DIR" checkout --detach "$COMMIT"
git -C "$DIR" submodule update --init --recursive
cmake -S "$DIR" -B "$DIR/build" -DSD_METAL=ON -DCMAKE_BUILD_TYPE=Release
cmake --build "$DIR/build" --config Release -j "$(sysctl -n hw.perflevel0.physicalcpu 2>/dev/null || echo 4)"
[ -x "$DIR/build/bin/sd-cli" ] && echo "built $DIR/build/bin/sd-cli at $COMMIT"
