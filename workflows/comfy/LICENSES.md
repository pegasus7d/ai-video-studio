# Workflows copied from others

Everything else in this folder is ours. ComfyUI's own *Export (API)* made all but `h3r-post.json` from the authors' files; the changes are listed.

| File | From | Changed |
|---|---|---|
| `relayvsr-x2.json` | Comfy-Org/workflow_templates `0b7d926`, `templates/utility_relayvsr_video_x2_upscale.json` | clip, seed and output name are slots; the trim node, which was connected to nothing, is left out |
| `seedvr2-x2.json` | the same, `templates/utility_seedvr2_3b_int8_upscale_video.json` | clip, seed, colour match and output name are slots |
| `h3-shot.json` | the same, `templates/video_minimax_h3_r2v.json` | pictures, prompt, seconds, shape, seed and output name are slots |
| `h3r-upscale.json` | mickmumpitz/mickmumpitz-studio `6868e4f`, `workflows/261029_MICKMUMPITZ_H3R-UPSCALE_1-0.json` | clip, prompt, pictures, seed and output name are slots; the third picture is switched on; the realism LoRA is bypassed (ADR 0042) |
| `h3r-post.json` | the same, `agent/templates/post_api.json` | clip, seeds and output name are slots; the stages and encode its author's agent uses for `film`: no phone camera, CRF 20 |

## mickmumpitz-studio

MIT License

Copyright (c) 2026 Mickmumpitz

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## workflow_templates

MIT License

Copyright (c) 2023-present Comfy Org

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
