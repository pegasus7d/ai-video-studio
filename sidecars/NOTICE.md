# Model notices

Weights the sidecars load at run time. None is redistributed in this repo; each is fetched
from Hugging Face into the local cache.

| Model | Used by | Licence | Attribution |
|---|---|---|---|
| Maya 2 Native, `maya-research/maya2-native` | `mlx_maya.py` (Hindi voice, ADR 0032) | Apache-2.0 | Maya Research |
| Mimi audio codec, `kyutai/moshiko-pytorch-bf16` (`tokenizer-e351c8d8-checkpoint125.safetensors`) | Maya 2's codec, loaded by mlx-audio | **CC-BY-4.0** | "Mimi" by Kyutai (https://huggingface.co/kyutai/mimi), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Used unmodified. |
| whisper-large-v3-turbo, `mlx-community/whisper-large-v3-turbo` | `mlx_maya.py` (checks each group was spoken whole) | MIT | OpenAI |
| ACE-Step 1.5 turbo, `ACE-Music/Ace-Step1.5` (DiT, VAE and Qwen3-Embedding-0.6B; not the 1.7B language model) and its code, `ACE-Music/ACE-Step-1.5` at 2e59c9d | `mlx_ace.py` (music beds, ADR 0035) | MIT (weights and code) | Copyright (c) 2026 ACEStep. The text encoder is Qwen's, Apache-2.0. |

A video made with these voices carries no licence obligation of its own; the CC-BY-4.0
credit above is for the codec, and a channel that wants to be thorough can repeat it in a
video description.

ACE-Step's model card allows commercial use of what it generates and says it was trained on
licensed tracks. Neither rules out a Content ID match on YouTube; none has been measured.
