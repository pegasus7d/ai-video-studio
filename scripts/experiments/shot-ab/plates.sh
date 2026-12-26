#!/bin/bash
# The three stylised plates of arms B and C: plates.sh <out dir>. Z-Image Turbo, 5 steps, as profiles/hybrid-3d.yaml.
set -euo pipefail
out=$(cd "$1" && pwd); here=$(cd "$(dirname "$0")" && pwd)
until mkdir ~/Lab/avs-wt/.heavy-lock 2>/dev/null; do sleep 15; done
trap 'rmdir ~/Lab/avs-wt/.heavy-lock' EXIT; trap 'exit 143' TERM; trap 'exit 130' INT; trap 'exit 129' HUP
cd "$here/../../.."
sidecars/.venv/bin/python -c 'import json,sys
for j in json.load(open(sys.argv[1])): print(json.dumps({**j, "steps": 5, "width": 720, "height": 1280, "outPath": f"{sys.argv[2]}/{j["unitId"]}.png"}))' "$here/plates.json" "$out" |
  AVS_IMAGE_VARIANT=z_image_turbo AVS_IMAGE_MODEL_PATH=mflux-community/z-image-turbo-mflux-q4 /usr/bin/time -l sidecars/.venv/bin/python sidecars/mlx_image.py
