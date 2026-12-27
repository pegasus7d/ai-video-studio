# Model notices

Weights the sidecars load at run time. None is redistributed in this repo; each is fetched
from Hugging Face into the local cache.

| Model | Used by | Licence | Attribution |
|---|---|---|---|
| Maya 2 Native, `maya-research/maya2-native` | `mlx_maya.py` (Hindi voice, ADR 0032) | Apache-2.0 | Maya Research |
| Mimi audio codec, `kyutai/moshiko-pytorch-bf16` (`tokenizer-e351c8d8-checkpoint125.safetensors`) | Maya 2's codec, loaded by mlx-audio | **CC-BY-4.0** | "Mimi" by Kyutai (https://huggingface.co/kyutai/mimi), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Used unmodified. |
| Libra-TTS, `Ekam/Libra-TTS` at a29b9e6, and its code, `ekambrar100/Libra-TTS` at b5db690 | `mlx_acted.py` (Hindi voices that show feeling, ADR 0053) | Apache-2.0 | Libra-TTS authors. Its card does not say whose its 8 voices are |
| ZONOS3-Mini, `Zyphra/ZONOS3-Mini` at 8843977, and its code at 9d9dfaa | the same | weights Apache-2.0, code MIT | Zyphra. Whose its two Hindi voices are was not checked |
| VoxCPM2, `mlx-community/VoxCPM2-8bit` at d527258 | the same; `sidecars/voices/asha.flac` is a recording it made from a description, of nobody real | Apache-2.0 | OpenBMB |
| whisper-large-v3-turbo, `mlx-community/whisper-large-v3-turbo` | `mlx_maya.py`, `mlx_acted.py` (checks each group was spoken whole) | MIT | OpenAI |
| Qwen3-VL 8B Instruct, Ollama `qwen3-vl:8b` (not a sidecar: `src/providers/judge/ollama-qwen3-vl.ts`) | the picture judge, ADR 0036 | Apache-2.0 | Qwen team, Alibaba |

| ACE-Step 1.5 turbo, `ACE-Music/Ace-Step1.5` (DiT, VAE and Qwen3-Embedding-0.6B; not the 1.7B language model) and its code, `ACE-Music/ACE-Step-1.5` at 2e59c9d | `mlx_ace.py` (music beds, ADR 0035) | MIT (weights and code) | Copyright (c) 2026 ACEStep. The text encoder is Qwen's, Apache-2.0. |
| **Stable Audio 3 medium**, `stabilityai/stable-audio-3-optimized` at 30cb264 (DiT, SAME-L decoder and T5Gemma), and its code, `Stability-AI/stable-audio-3` at 4007b6f | `mlx_sa3.py` (sound effects, ADR 0055) | weights: **Stability AI Community License: commercial use needs registering with Stability first, and ends at $1M of yearly revenue**; T5Gemma under Google's Gemma terms; code MIT | Stability AI; Google. The texts come with the download (`LICENSE.md`, `LICENSE_GEMMA.md`, `NOTICE`) |
| MapAnything, `facebook/map-anything-apache` at 00f9c24, and its code, `facebookresearch/map-anything` at b9e220c | an experiment, its script removed 2026-12-27; the weights are still on disk | Apache-2.0 (this checkpoint and the code; the other checkpoint, `facebook/map-anything`, is CC-BY-NC-4.0 and is not used) | Meta Platforms, Inc. Its DINOv2 encoder code comes from `facebookresearch/dinov2` through torch.hub, Apache-2.0. |
| MiniMax H3 with the 8-step turbo LoRA, its VAEs and text encoder (pinned in `scripts/h3/prepare.sh`; not a sidecar: `scripts/h3.sh`, on a GPU elsewhere) | animated shots, ADR 0043 | **MiniMax H3 Community License, read 2026-12-27: it grants nothing in the USA, the EU, the UK or South Korea, neither running the model nor using or showing its output there** (II, V.4; api@minimax.io for a licence). A public post must say it is machine-generated (Exhibit A 12); a commercial product shows the name "MiniMax H3" (IV.2). MiniMax claims no rights over the output (VI.4) | MiniMax; LoRA by lightx2v, HyperFlow by VideoRebirthAI, both under the same licence; text encoder Qwen3-VL-32B, Apache-2.0 |
| `scripts/h3/continue.dgl` is adapted from two templates of stable-diffusion.cpp, `leejet/stable-diffusion.cpp` at bebb0a4 | an H3 shot that goes on from a clip | MIT | Copyright (c) 2023 leejet |
| **SHARP, `apple/Sharp` at 50753d9** (`sharp_2572gikvuh.pt`), and its code, `apple/ml-sharp` at aed6527 | an experiment, its script removed 2026-12-27 | **RESEARCH ONLY: the weights are under the Apple Machine Learning Research Model License (non-commercial scientific research; no product or service). Never for paid use, and never for a published or monetised video.** The code has its own Apple licence (`LICENSE` in that repo) | Apple Inc. "Apple Machine Learning Research Model is licensed under the Apple Machine Learning Research Model License Agreement." |
| ComfyUI v0.50.0, `comfyanonymous/ComfyUI` at 908b255 (not a sidecar: `scripts/comfy/install.sh`, ADR 0041) | `comfy/workflow`, as a separate program over HTTP | GPL-3.0; not redistributed | ComfyUI authors |
| ComfyUI-GGUF, `city96/ComfyUI-GGUF` at 6ea2651, a ComfyUI node pack | `wan2.1-vace-repaint` | Apache-2.0 | city96 |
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

Blender and its scripts were removed on 2026-12-27 (ADR 0043). The 3D models downloaded for it are still in
`models/blender/downloads/` and nothing uses them; whose each one is, and its licence, is in `models/blender/assets.yaml`.
**The flying bald eagle is CC-BY-4.0: a video that shows it must credit "Eagle" by martina.fabricci (Sketchfab), CC BY 4.0.**

ACE-Step's model card allows commercial use of what it generates and says it was trained on
licensed tracks. Neither rules out a Content ID match on YouTube; none has been measured.
