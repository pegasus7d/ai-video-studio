#!/bin/bash
# Weights for a workflow too big for the Mac, pinned and checked; for a Colab VM (scripts/colab/comfy.sh fetch).
#   fetch.sh seedvr2|relayvsr|h3-shot|h3|ltx <models-dir>
#   seedvr2   4.0 GB: SeedVR2 3B (Apache-2.0) for seedvr2-x2.
#   relayvsr  5.3 GB: RelayVSR x2 (Apache-2.0) for relayvsr-x2.
#   h3-shot  42.7 GB: MiniMax H3 for h3-shot, the same licence as h3 below.
#   h3   ~50 GB: MiniMax H3 for h3-reference, h3-depth and h3r-upscale. Its licence wants an application first from the EU, the UK, South Korea and the USA.
#   ltx  ~41 GB: LTX-2.5 and Layout to Render. Gated: HF_TOKEN of an account that accepted the licence on both pages.
set -euo pipefail
D=$2
HF=https://huggingface.co
get() { # <folder> <url> <sha256>
  local f; f="$D/comfy/$1/$(basename "$2")"
  [ ! -f "$f" ] || return 0
  mkdir -p "$(dirname "$f")"
  # the header goes in by stdin: an argument would show in the process list
  curl -sSfL --retry 5 -C - -H @- -o "$f.part" "$2" <<<"${HF_TOKEN:+Authorization: Bearer $HF_TOKEN}"
  echo "$3  $f.part" | sha256sum -c --quiet
  mv "$f.part" "$f"; echo "$(basename "$f") after $SECONDS s"
}
pids=()
case $1 in
  seedvr2)
    S=$HF/Comfy-Org/SeedVR2/resolve/a31b4bb015e3c4c5e0f518cfbe071c808e3929ce
    get diffusion_models $S/diffusion_models/seedvr2_3b_int8_convrot.safetensors c3dec8bcc5916843a8a858572970597462e1f2dc598d6dfd818f6cd40f53a157 & pids+=($!)
    get vae $S/vae/seedvr2_ema_vae_fp16.safetensors 20678548f420d98d26f11442d3528f8b8c94e57ee046ef93dbb7633da8612ca1 & pids+=($!)
    ;;
  h3-shot)
    H=$HF/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e
    get diffusion_models $H/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors 9255f52b6677845ad238f20dfaafa94727053694127ab7f255c048f0f9365779 & pids+=($!)
    get text_encoders $H/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors 35a88d51044231fe332301d7a62aa81e3f2cba62febeb446e2c1e3e0ef76f2c6 & pids+=($!)
    get vae $H/vae/minimax_h3_video_vae_int8_convrot.safetensors 52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e & pids+=($!)
    get vae $H/vae/minimax_h3_audio_vae_fp32.safetensors 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48 & pids+=($!)
    get loras $H/loras/minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors 5b9ab5ade15d0775676d01a907268a69a1468dc6033b3b0d3ded5502f3ebb84c & pids+=($!)
    get latent_upscale_models $H/latent_upscale_models/minimax_h3_latent_upscaler_3d_v1_bf16.safetensors 4f57821f5837f32f7142b67d815606dbd7550f194e5c769f7d6c3f83b146a5e6 & pids+=($!)
    ;;
  relayvsr)
    R=$HF/Comfy-Org/RelayVSR/resolve/202c35eb0a5bb64b7017d5a09ea9acea87b7a081
    get diffusion_models $R/diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors 240e75e0c17cf2845d559b25254a230ff7458f81449d7a8c5e7e3fb8275c7b3c & pids+=($!)
    get vae $R/vae/relayvsr_flash_vae_x2_fp32.safetensors b5bb0339acb5b52545911ea29a51b4c5b805776a779222b5a14591571f42e21c & pids+=($!)
    ;;
  h3)
    H=$HF/Comfy-Org/MiniMax-H3/resolve/7361244d1a5a44bb6d1b3e72b9b2fe3d7bba968e
    get diffusion_models $H/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors 9255f52b6677845ad238f20dfaafa94727053694127ab7f255c048f0f9365779 & pids+=($!)
    get text_encoders $H/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors 35a88d51044231fe332301d7a62aa81e3f2cba62febeb446e2c1e3e0ef76f2c6 & pids+=($!)
    get vae $H/vae/minimax_h3_video_vae_fp16.safetensors 7c1f131492e7eddacaac9069a61b81bdd39de5cc96561e677c5eab1cdce5e522 & pids+=($!)
    get vae $H/vae/minimax_h3_audio_vae_fp32.safetensors 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48 & pids+=($!)
    get model_patches $H/model_patches/minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors 890af58bb350f0c2f6c409b1c67ea8f4196654297d037769b72de1e6f504c612 & pids+=($!)
    get loras $HF/drbaph/MiniMax-H3-Turbo-Lora-ComfyUI/resolve/bb2bc497cbaca89dadd0bcf1856eed4f8275be20/minimax_h3_turbo_v4_step600_ema_pruned_comfyui.safetensors 7098acf3ee75028fd9fcd948f50fcc8d995057fabb76f86bd3ca2c0ffc58e409 & pids+=($!)
    get loras $HF/lightx2v/Minimax-h3-Turbo/resolve/ff0edf44b7a96e1b1b4a0c84287dfe9f6a7d133e/minimax_h3_fl2v_turbo_4step_v1.1_768p_comfyui_bf16.safetensors 449d80f301ac571622c72e28b8fd72a4b3681b7a8df8a92f17c8f6ec43f56558 & pids+=($!)
    ;;
  ltx)
    : "${HF_TOKEN:?the LTX repos are gated: accept the licence on Hugging Face and give a read token}"
    M=$HF/Lightricks/LTX-2.5/resolve/69ecadd4932572caf956135d41cbcdbd697aa442
    L=$HF/Lightricks/LTX-2.5-22b-IC-LoRA-Layout-To-Render/resolve/892901ee494ccc0b19b0928c68c12c230fa3a06b
    get diffusion_models $M/diffusion_models/ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors c4279eeff115cbeaca494bd2183e7d768c38fe85a184dc6afbb7159157c44334 & pids+=($!)
    get text_encoders $M/text_encoders/gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors 6ce688a0aa98a5fa36a9f1e6c3f42152a498cc2b53ee8c15674c64244f91487f & pids+=($!)
    get vae $M/vae/ltx-2.5-video-vae-bf16.safetensors 847e14ca7f3355debca0cea4eaa24ac0fbcdf0061da054ac89ca638a869ddba3 & pids+=($!)
    get latent_upscale_models $M/latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors eb5a71fe4068ee87ccdb1c3aa635e547ca76bd2d30ae20ae889f2c325c0677e8 & pids+=($!)
    get loras $L/ltx-2.5-22b-ic-lora-layout-to-render-1.0.safetensors 77567d81d71b4df558d622dffc0ec218ba1e22c69b2932f6fa12f34772697eae & pids+=($!)
    ;;
  *) echo "fetch what? seedvr2, relayvsr, h3-shot, h3 or ltx" >&2; exit 1 ;;
esac
for p in "${pids[@]}"; do wait "$p"; done
