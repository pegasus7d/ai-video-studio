#!/bin/bash
# Installs ComfyUI (GPL-3.0, run as a separate program, ADR 0041) and the custom nodes that were read first,
# each at a pinned commit. The same script serves the Mac and a Colab VM.
#
#   scripts/comfy/install.sh [node ...]     node: gguf (default) | looks | h3-upscale | h3-combined | ltx
#
# COMFY_DIR     where it goes (default vendor/ComfyUI)
# COMFY_MODELS  the models folder it reads (default models/), through extra_model_paths.yaml: nothing is copied
# COMFY_SYSTEM=1  use the machine's own Python and torch (Colab) instead of a venv
set -euo pipefail
cd "$(dirname "$0")/../.."
DIR=${COMFY_DIR:-vendor/ComfyUI}
MODELS=${COMFY_MODELS:-models}
mkdir -p "$DIR" "$MODELS"
DIR=$(cd "$DIR" && pwd) MODELS=$(cd "$MODELS" && pwd -P)

pin() { # <dir> <url> <commit>
  [ -d "$1/.git" ] || { git init -q "$1" && git -C "$1" remote add origin "$2"; }
  [ "$(git -C "$1" rev-parse -q --verify HEAD || true)" = "$3" ] && return
  git -C "$1" fetch -q --depth 1 origin "$3"
  GIT_LFS_SKIP_SMUDGE=1 git -C "$1" -c filter.lfs.process= -c filter.lfs.smudge= -c filter.lfs.required=false checkout -q --detach "$3"   # sample pictures only
}
pin "$DIR" https://github.com/comfyanonymous/ComfyUI 908b255d84823bcd8449ce149bdd1ef3706a6490   # v0.50.0

[ $# -gt 0 ] || set -- gguf
WANT=(-r "$DIR/requirements.txt")
for node in "$@"; do case $node in
  gguf) # GGUF weights. Read 2026-12-27: no network, no process spawning, no install hook.
    pin "$DIR/custom_nodes/ComfyUI-GGUF" https://github.com/city96/ComfyUI-GGUF 6ea2651e7df66d7585f6ffee804b20e92fb38b8a
    WANT+=(-r "$DIR/custom_nodes/ComfyUI-GGUF/requirements.txt") ;;
  h3-combined) # MiniMax H3: a start frame and character references together. Read 2026-12-27: the same; it patches two H3 methods on old cores only.
    pin "$DIR/custom_nodes/MiniMax-H3-Combined" https://github.com/entropicnoise/MiniMax-H3-Combined-Image-And-Reference-to-Video 40c74969fd805174bf3e1aed1f83f66ef7de6838 ;;
  looks) # Film colour, halation and grain (MIT, CPU). Read 2026-12-27: no network; ffmpeg is run only by its unused compression look. The rest of the
    # pack is left out: it wants ultralytics, which reports usage, and hooks the prompt queue.
    pin "$DIR/packs/mickmumpitz" https://github.com/mickmumpitz/ComfyUI-Mickmumpitz-Nodes 0440974bf48571dc18e04d301232e54b348cdc7c
    ln -sfn "$DIR/packs/mickmumpitz/nodes/looks" "$DIR/custom_nodes/H3R-Looks"
    WANT+=(opencv-python-headless) ;;
  h3-upscale) # MiniMax H3 re-draw of a finished clip in pieces (MIT), at the commit h3r-upscale.json's author pins: later ones want more settings.
    # Read 2026-12-27: no network, no processes, no install hook. Its latent upscaler, which we do not use, unpickles a .pth: never give it one.
    pin "$DIR/custom_nodes/Comfyui-MMH3-UltimateUpscale" https://github.com/bbaudio-2025/Comfyui-MMH3-UltimateUpscale 6db8fa5a4e4ca0718d2ea8d08002ea899fe27721 ;;
  ltx) # LTX-2.5 IC-LoRA guides. Read 2026-12-27: no install hook; one node, GemmaAPITextEncode, posts the prompt to api.ltx.video and unpickles the answer. Never use it.
    pin "$DIR/custom_nodes/ComfyUI-LTXVideo" https://github.com/Lightricks/ComfyUI-LTXVideo ced6bad92b82f90028e1e1fd5a37527302550fc5
    WANT+=(-r "$DIR/custom_nodes/ComfyUI-LTXVideo/requirements.txt") ;;
  *) echo "unknown node pack $node: read its code, then pin it here" >&2; exit 1 ;;
esac; done

if [ "${COMFY_SYSTEM:-}" = 1 ]; then PIP=(python3 -m pip install -q) PY=python3; else
  [ -x "$DIR/.venv/bin/python" ] || uv venv -q --python 3.12 "$DIR/.venv"
  PY="$DIR/.venv/bin/python" PIP=(uv pip install -q --python "$PY")
fi
"${PIP[@]}" "${WANT[@]}"

cat > "$DIR/extra_model_paths.yaml" <<YAML
studio:
  base_path: $MODELS
  diffusion_models: |
    wan2.1-vace-1.3b-gguf
    wan2.2-ti2v-5b-gguf
    comfy/diffusion_models
  text_encoders: |
    wan2.2-ti2v-5b-gguf/umt5
    comfy/text_encoders
  loras: |
    wan2.1-vace-1.3b-gguf/loras
    comfy/loras
  vae: |
    wan2.1-vace-1.3b-gguf
    wan2.2-ti2v-5b-gguf
    wan2.2-ti2v-5b-gguf/VAE
    comfy/vae
  latent_upscale_models: comfy/latent_upscale_models
  model_patches: comfy/model_patches
YAML
"$PY" -c "import torch; print('torch', torch.__version__, 'mps', torch.backends.mps.is_available(), 'cuda', torch.cuda.is_available())"
echo "ComfyUI v0.50.0 in $DIR, models from $MODELS, nodes: $*"
