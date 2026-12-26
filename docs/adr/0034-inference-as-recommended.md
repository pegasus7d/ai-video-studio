# 0034 Models run the way their makers recommend: prompts say what is there where that measured no worse, one measured gain, one encode spec — amends 0031 and 0032

Status: accepted (inference audit 2026-12, `~/Lab/refs/research/inference-audit.md`; numbers in `docs/experiments.md`, "Inference audit fixes").

Decision:
- **An animal story's pictures say what is there**: ", framed like a wildlife documentary", replacing ADR 0032's ", no people". FLUX.2 has no
  negative prompt. Wan does: "new objects" moved there.
  The empty place behind a 3D subject (ADR 0033) keeps ", no people": "wildlife" there would ask for a second animal.
- **The image tail stays ", no text, no letters"**, the one exception, with the OCR retry.
- **The mix gets one constant gain and a true-peak limiter**, measured first (`mixGain`), replacing ADR 0031's single-pass loudnorm. The target
  is unchanged: -14 LUFS, -1.5 dBTP.
- **One encode spec for every renderer** (`src/shared/encode.ts`): BT.709 converted and tagged, AAC 320k stereo, index at the front.
- **The pack's temperature is the one a run uses.** A profile may still override it. Pipeline calls to qwen (`tuned`) carry qwen's own sampling;
  a structured one is at most 0.3 with its schema in the prompt.
- **Hindi captions are timed by whisper-large-v3-turbo**; English stays on small. Maya's check never conditions one window on the last.

Why not:
- A positive image tail: both that were tried drew more captions (2 of 20 pictures, against 1), and "plain clean surfaces" greyed out backgrounds.
- "only the animals and their natural world": it added herds and cattle, and took the rope away from a tethered elephant.
- `loudnorm` with `linear=true`: speech peaks too far above its loudness for a plain gain to reach -14 under -1.5 dBTP, and there ffmpeg goes back to
  dynamic mode without a word. It did on all three films measured.
- Colour tags alone: the frames are BT.601, so a BT.709 tag on them would be false.
- `tuned` for the editor, cutter and locator: their evals were measured on the daemon's defaults. Moving them is its own measured change.
