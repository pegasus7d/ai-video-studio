# Model notices

Weights the sidecars load at run time. None is redistributed in this repo; each is fetched
from Hugging Face into the local cache.

| Model | Used by | Licence | Attribution |
|---|---|---|---|
| Maya 2 Native, `maya-research/maya2-native` | `mlx_maya.py` (Hindi voice, ADR 0032) | Apache-2.0 | Maya Research |
| Mimi audio codec, `kyutai/moshiko-pytorch-bf16` (`tokenizer-e351c8d8-checkpoint125.safetensors`) | Maya 2's codec, loaded by mlx-audio | **CC-BY-4.0** | "Mimi" by Kyutai (https://huggingface.co/kyutai/mimi), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Used unmodified. |
| whisper-large-v3-turbo, `mlx-community/whisper-large-v3-turbo` | `mlx_maya.py` (checks each group was spoken whole) | MIT | OpenAI |
| Z-Image Turbo, `mflux-community/z-image-turbo-mflux-q4` (4-bit of `Tongyi-MAI/Z-Image-Turbo`) | `mlx_image.py` (generated stills, ADR 0036) | Apache-2.0, both cards | Tongyi-MAI |
| Qwen3-VL 8B Instruct, Ollama `qwen3-vl:8b` (not a sidecar: `src/providers/judge/ollama-qwen3-vl.ts`) | the picture judge, ADR 0036 | Apache-2.0 | Qwen team, Alibaba |

A video made with these voices carries no licence obligation of its own; the CC-BY-4.0
credit above is for the codec, and a channel that wants to be thorough can repeat it in a
video description.

# The Blender script

`blender_scene.py` calls `bpy` and runs inside Blender (GPL-3.0-or-later), so that one file is
**GPL-3.0-or-later** too. It imports nothing from the studio, and the studio runs Blender as a
separate program through files and a command line (ADR 0033). What it renders is not covered
by the GPL. Each 3D model's licence and credit line are in `models/blender/assets.yaml`.
Both packs in use (Quaternius, Animal Pack Vol. 2 and Farm Animals) are CC0; a saved copy of
each one's OpenGameArt page is the proof, beside the downloads and like them not committed:
`models/blender/downloads/{animal-pack-vol2,farm-animals}/LICENSE-PROOF-opengameart-CC0.html`.
