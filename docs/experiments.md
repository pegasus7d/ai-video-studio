# Experiments

One row per thing tried. **Including failures** — the point is that a future agent does not
re-discover them. Required before changing a default in `profiles/base.yaml`.

| Date | Hypothesis | Change | Bench delta | Verdict | ADR |
|---|---|---|---|---|---|
| 2026-12-06 | mlx_audio and mlx_whisper keep stdout clean enough for the JSONL protocol | — | — | **False.** mlx_audio prints "Creating new KokoroPipeline" to stdout and corrupted the stream mid-batch. `_proto.py` now captures the real stdout at import and rebinds `sys.stdout` to stderr. | — |
| 2026-12-06 | Mock STT output is representative enough to validate compose | — | — | **False.** Whisper emits words that overlap their neighbour and overrun the clip; the mock never did, so Timeline validation failed on first real data. compose now normalises cue boundaries. | — |
| 2026-12-06 | FLUX.2-klein needs ~24 GB on disk, so a lighter model is required for 16 GB | `mlx/flux2-klein` now loads `mflux-community/flux2-klein-4b-mflux-q4` via `model_path` instead of the upstream repo | 23.7 GB -> **4.6 GB** on disk | **Kept.** The upstream repo bundles every precision; only the quantized weights are ever loaded. Checked the alternatives first — Z-Image-Turbo q4 is 5.9 GB and Fibo-lite q4 is 7.8 GB, so FLUX.2-klein is the *smallest* at equal precision. Published "Z-Image fits 16 GB, FLUX.2 needs 24 GB" advice compares unquantized FLUX with quantized Z-Image. | — |
| 2026-12-06 | zoompan's `d` sets a shot's length | — | shots were 24x too long | **False.** `d` is output frames PER INPUT FRAME; `-loop 1 -t 1` fed it fps frames. One input frame per shot now. | — |

## How to add a row

1. `bun run bench --label before`
2. Make the change (usually a profile param, not code)
3. `bun run bench --label after`
4. `avs bench:compare before after`
5. Add the row. If kept and it changes a default, write an ADR.
