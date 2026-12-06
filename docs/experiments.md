# Experiments

One row per thing tried. **Including failures** — the point is that a future agent does not
re-discover them. Required before changing a default in `profiles/base.yaml`.

| Date | Hypothesis | Change | Bench delta | Verdict | ADR |
|---|---|---|---|---|---|
| 2026-12-06 | mlx_audio and mlx_whisper keep stdout clean enough for the JSONL protocol | — | — | **False.** mlx_audio prints "Creating new KokoroPipeline" to stdout and corrupted the stream mid-batch. `_proto.py` now captures the real stdout at import and rebinds `sys.stdout` to stderr. | — |
| 2026-12-06 | Mock STT output is representative enough to validate compose | — | — | **False.** Whisper emits words that overlap their neighbour and overrun the clip; the mock never did, so Timeline validation failed on first real data. compose now normalises cue boundaries. | — |
| 2026-12-06 | FLUX.2-klein needs ~24 GB on disk, so a lighter model is required for 16 GB | `mlx/flux2-klein` now loads `mflux-community/flux2-klein-4b-mflux-q4` via `model_path` instead of the upstream repo | 23.7 GB -> **4.6 GB** on disk | **Kept.** The upstream repo bundles every precision; only the quantized weights are ever loaded. Checked the alternatives first — Z-Image-Turbo q4 is 5.9 GB and Fibo-lite q4 is 7.8 GB, so FLUX.2-klein is the *smallest* at equal precision. Published "Z-Image fits 16 GB, FLUX.2 needs 24 GB" advice compares unquantized FLUX with quantized Z-Image. | — |
| 2026-12-06 | qwen2.5:7b-instruct can write factual documentary narration unaided | — | — | **False, and it is the product risk, not a bug.** A 2-minute script on Mallory and Irvine (1924) opened with "Edmund Hillary and Tenzing Norgay stand at the South Col" — they summited in 1953 — and routed the pair up the Lhotse Face and Khumbu Icefall, both on the *south* side; they climbed the north ridge. Fluent, confident, wrong. `00-overview` ranks the script FIRST for perceived quality, so for history this needs grounding (source text in the prompt), a larger model, or human review. Not solvable by prompt polish. | — |
| 2026-12-06 | A migration that passes the test suite is safe to ship | gave `stage_runs.seq` a default; added a static check that no migration adds NOT NULL without one | broke the real manifest, passed 266 tests | **False.** SQLite accepts `ADD COLUMN NOT NULL` with no default on an EMPTY table and refuses it on a populated one. Every test starts from a fresh database, so the only case a user actually hits — upgrading a database with data — had no coverage at all. | — |
| 2026-12-06 | A millisecond timestamp is enough to order events within a run | added an explicit `seq` column to `stage_runs` | a flaky test, ~1 run in 3 | **False.** Mock stages finish inside a millisecond, so two stages routinely share a `startedAt` and the tie broke arbitrarily — trace listed `beats` before `script`. Execution order is now recorded, not inferred from the clock. | — |
| 2026-12-06 | `small_text_encoder` is a free memory saving for FLUX.2-klein-4B | turned it off (`AVS_IMAGE_SMALL_TEXT_ENCODER=0`) | 20 min hang -> 24 s per image | **False, and expensive.** mflux's `Flux2SmallTextEncoder.load()` fetches a SEPARATE repo (`AiArtLab/qwen3-0.6b-4b-adapter`) plus more encoder weights that the q4 build does not ship, so enabling it silently starts another download. The q4 repo's own `text_encoder/0+1` are already on disk. | — |
| 2026-12-06 | RSS is a usable proxy for an MLX model's memory | switched to `mlx.get_peak_memory()`, reported per unit | RSS 0.06–3.18 GB vs MLX 4.9 GB | **False.** MLX allocates through unified memory that `ps` reports inconsistently — sampling the same generation gave a 50x spread. Measured: **4.9 GB @ 960x544, 6.03 GB @ 1920x1088**. `ramGB` is set from this, not from a guess. | — |
| 2026-12-06 | A provider may report the image size it was asked for | sidecar reads the produced file instead | — | **False.** FLUX rounds both dimensions down to a multiple of 16, so a 960x540 request returns 960x528. The manifest had been recording the request, which is a false value in a column ADR 0010 says must be the truth. | — |
| 2026-12-06 | zoompan's `d` sets a shot's length | — | shots were 24x too long | **False.** `d` is output frames PER INPUT FRAME; `-loop 1 -t 1` fed it fps frames. One input frame per shot now. | — |

## How to add a row

1. `bun run bench --label before`
2. Make the change (usually a profile param, not code)
3. `bun run bench --label after`
4. `avs bench:compare before after`
5. Add the row. If kept and it changes a default, write an ADR.
