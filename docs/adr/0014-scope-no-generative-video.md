# 0014 No local generative video in the main path
Status: accepted
Decision: The product is narrated story video built from still images with Ken Burns motion. Local text-to-video is an optional provider (`video: [mlx/wan2.1-1.3b, none]`), never a requirement.
Why: A 22B video model does not fit in 16 GB, and quantization, layer streaming and language choice do not change that — streaming costs multiply by denoising step count, and video activations scale with frames times resolution. 15 minutes of local text-to-video is ~28 hours; the same 15 minutes as stills is ~27 minutes. The genre convention is stills over narration anyway.
Consequence: `none` is a legal terminal in every chain, so the video ships whether or not a video model is available. Swapping to a paid API for hero shots is a profile change, not a rewrite.
