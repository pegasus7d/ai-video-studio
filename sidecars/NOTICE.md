# Model notices

Weights the sidecars load at run time. None is redistributed in this repo; each is fetched
from Hugging Face into the local cache.

| Model | Used by | Licence | Attribution |
|---|---|---|---|
| Maya 2 Native, `maya-research/maya2-native` | `mlx_maya.py` (Hindi voice, ADR 0032) | Apache-2.0 | Maya Research |
| Mimi audio codec, `kyutai/moshiko-pytorch-bf16` (`tokenizer-e351c8d8-checkpoint125.safetensors`) | Maya 2's codec, loaded by mlx-audio | **CC-BY-4.0** | "Mimi" by Kyutai (https://huggingface.co/kyutai/mimi), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Used unmodified. |
| whisper-large-v3-turbo, `mlx-community/whisper-large-v3-turbo` | `mlx_maya.py` (checks each group was spoken whole) | MIT | OpenAI |
| Z-Image Turbo, `mflux-community/z-image-turbo-mflux-q4` (4-bit of `Tongyi-MAI/Z-Image-Turbo`) | `mlx_image.py`, asked for only by `scripts/experiments/{shot-ab,vace-proof}/` (the studio's provider was removed 2026-12-26) | Apache-2.0, both cards | Tongyi-MAI |
| Qwen3-VL 8B Instruct, Ollama `qwen3-vl:8b` (not a sidecar: `src/providers/judge/ollama-qwen3-vl.ts`) | the picture judge, ADR 0036 | Apache-2.0 | Qwen team, Alibaba |

| ACE-Step 1.5 turbo, `ACE-Music/Ace-Step1.5` (DiT, VAE and Qwen3-Embedding-0.6B; not the 1.7B language model) and its code, `ACE-Music/ACE-Step-1.5` at 2e59c9d | `mlx_ace.py` (music beds, ADR 0035) | MIT (weights and code) | Copyright (c) 2026 ACEStep. The text encoder is Qwen's, Apache-2.0. |
| MapAnything, `facebook/map-anything-apache` at 00f9c24, and its code, `facebookresearch/map-anything` at b9e220c | `scripts/experiments/tools3d/depth.py` (an experiment: no provider uses it yet) | Apache-2.0 (this checkpoint and the code; the other checkpoint, `facebook/map-anything`, is CC-BY-NC-4.0 and is not used) | Meta Platforms, Inc. Its DINOv2 encoder code comes from `facebookresearch/dinov2` through torch.hub, Apache-2.0. |
| **SHARP, `apple/Sharp` at 50753d9** (`sharp_2572gikvuh.pt`), and its code, `apple/ml-sharp` at aed6527 | `scripts/experiments/sharp/` (an experiment: no provider uses it) | **RESEARCH ONLY: the weights are under the Apple Machine Learning Research Model License (non-commercial scientific research; no product or service). Never for paid use, and never for a published or monetised video.** The code has its own Apple licence (`LICENSE` in that repo) | Apple Inc. "Apple Machine Learning Research Model is licensed under the Apple Machine Learning Research Model License Agreement." |
| Wan2.1 VACE 1.3B, `Comfy-Org/Wan_2.1_ComfyUI_repackaged` at ddc3310 (`wan2.1_vace_1.3B_fp16.safetensors`) (not a sidecar: `src/providers/video/sdcpp-wan2.1-vace-1.3b-repaint.ts`) | the repaint, ADR 0039 | Apache-2.0 | Wan team, Alibaba |
| Self-Forcing DMD LoRA for Wan2.1 1.3B, rank 32, `Kijai/WanVideo_comfy` at 8260d42 | the repaint's four steps | **None stated by the LoRA's repo.** It is extracted from Self-Forcing, Apache-2.0 on both its code (`guandeh17/Self-Forcing`) and its weights (`gdhe17/Self-Forcing`), read 2026-12-26 | Self-Forcing by Xun Huang et al.; LoRA extraction by Kijai |
| `taew2_1`, `madebyollin/taehv` at 9055eee | the repaint's encoder and decoder | MIT | madebyollin |
| ComfyUI v0.50.0, `comfyanonymous/ComfyUI` at 908b255 (not a sidecar: `scripts/comfy/install.sh`, ADR 0041) | `comfy/workflow`, as a separate program over HTTP | GPL-3.0; not redistributed | ComfyUI authors |
| ComfyUI-GGUF, `city96/ComfyUI-GGUF` at 6ea2651, a ComfyUI node pack | the two Wan workflows | Apache-2.0 | city96 |
| MiniMax-H3-Combined, `entropicnoise/MiniMax-H3-Combined-Image-And-Reference-to-Video` at 40c7496, a node pack | nothing yet; `install.sh h3-combined` | GPL-3.0 | entropicnoise |
| ComfyUI-Mickmumpitz-Nodes, `mickmumpitz/ComfyUI-Mickmumpitz-Nodes` at 0440974: only its `nodes/looks` folder is loaded | `film-look` | MIT | Copyright (c) 2025 MickMumpitz |
| Comfyui-MMH3-UltimateUpscale, `bbaudio-2025/Comfyui-MMH3-UltimateUpscale` at c10e114, a node pack | `h3-upscale` | MIT | Copyright (c) 2026 bbaudio-2025 |
| `h3-upscale.json` and `film-look.json` are adapted from H3R-UPSCALE and H3R-POST, `mickmumpitz/mickmumpitz-studio` at 6868e4f | the workflow files | MIT | Copyright (c) 2026 Mickmumpitz |
| MiniMax H3 turbo LoRA v4, `drbaph/MiniMax-H3-Turbo-Lora-ComfyUI` at bb2bc49 | `h3-upscale`, on Colab only | Apache-2.0 by its card; made from H3, so H3's licence applies too | drbaph |
| ComfyUI-LTXVideo, `Lightricks/ComfyUI-LTXVideo` at ced6bad, a node pack | `ltx2.5-layout-to-render` | **LTX-2 Community License**; its `GemmaAPITextEncode` node sends the prompt to Lightricks and must not be used | Lightricks |
| LTX-2.5 and Layout to Render, `Lightricks/LTX-2.5` at 69ecadd (gated) | the same, on Colab only | **LTX-2.x Community License**: free under $10M yearly revenue; a video must say it is machine-made; its watermark must stay | Lightricks |
| `ltx2.5-layout-to-render.json` is adapted from `amirmushichge/blender-ltx-layout-to-render` at e661f6f | the workflow file | MIT | amirmushichge |
| MiniMax H3, `Comfy-Org/MiniMax-H3` at 7361244, and its turbo LoRA, `lightx2v/Minimax-h3-Turbo` at ff0edf4 | `h3-reference`, `h3-depth` and `h3-upscale`, on Colab only | **MiniMax H3 community licence**: users in the EU, the UK, South Korea and the USA must apply first | MiniMax |

A video made with these voices carries no licence obligation of its own; the CC-BY-4.0
credit above is for the codec, and a channel that wants to be thorough can repeat it in a
video description.

`vace_window.dgl` is derived from a template of stable-diffusion.cpp (`dgl-templates/wan/wan2-1-vace-1-3b-video2video.dgl`
at 571e42f): MIT License, Copyright (c) 2023 leejet. The changes are listed in the file; the licence text is `LICENSE.stable-diffusion.cpp`.

The brief for ADR 0039 called Self-Forcing non-commercial. Its published licences do not say that; the LoRA's own repo is
silent, so ask Kijai before relying on it for anything that must be cleared.

# The Blender scripts

`blender_scene.py` and `blender_world.py` call `bpy` and run inside Blender (GPL-3.0-or-later), so they
are **GPL-3.0-or-later** too, with `blender_moves.py`, which `blender_world.py` imports. They import nothing
else from the studio, and the studio runs Blender as a separate program through files and a command line (ADR 0033). What it renders is not covered
by the GPL. Each 3D model's licence and credit line are in `models/blender/assets.yaml`.
Both packs in use (Quaternius, Animal Pack Vol. 2 and Farm Animals) are CC0; a saved copy of
each one's OpenGameArt page is the proof, beside the downloads and like them not committed:
`models/blender/downloads/{animal-pack-vol2,farm-animals}/LICENSE-PROOF-opengameart-CC0.html`.

The scans behind `world.yaml` (ADR 0038): Poly Haven's rocks, plants and skies are CC0, and so is the golden
eagle, a museum's own scan. **The flying bald eagle is CC-BY-4.0: a video that shows it must credit
"Eagle" by martina.fabricci (Sketchfab), CC BY 4.0.** Its Sketchfab page was gone on 2026-12-26; the
licence is as recorded in the Hugging Face dataset `allenai/objaverse`.

ACE-Step's model card allows commercial use of what it generates and says it was trained on
licensed tracks. Neither rules out a Content ID match on YouTube; none has been measured.
