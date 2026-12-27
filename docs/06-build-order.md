# 06 — What is next, and what is deliberately absent

*Read this before adding something that looks missing.*

The ordering principle: script, voice and pacing before pictures (`00-overview.md`), and a real video before anything is
hardened. A seam is built when two real implementations exist (ADR 0011).

## Next

| | What it needs |
|---|---|
| Test the upscales and `h3-shot` | one short clip on a Colab T4 through ComfyUI (`08-running.md`); their time and cost are not known |
| Continue a clip from the chat | `scripts/h3.sh` does it by hand; no stage asks for it |
| Per-shot render units | an edit re-encodes the whole video; this would make one cost seconds |
| Thermal pacing | the machine has no fan and nothing slows a long batch down |
| `avs compare`, `bench` | recorded timings to compare a change against |

## Deliberately absent

Do not add these without an ADR.

| Absent | Why |
|---|---|
| An agent framework | stages and their inputs are known ahead of time; content-addressed resume does more than graph replay (ADR 0013, 0016) |
| Local generative video | a model of that size does not fit in 16 GB (ADR 0014); H3 on Colab is the animator (ADR 0043, 0050) |
| Generated write endpoints (`gen:crud`) | every table is append-only and content-addressed; a row that can be edited can drift from the bytes it names |
| A `plugins/` directory, npm plugin loading | one consumer |
| A `contribute()` hook on `compose` | one stage would use it |
| A separate trace file | the manifest is the trace (ADR 0010) |
