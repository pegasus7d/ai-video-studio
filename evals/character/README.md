# `character` corpus

Twenty narrated sentences for the lip-sync gate (plan 07 §3.2, slice S11): real Kokoro
narration (`af_heart`), 3–8 s each, as 32 kbps Opus, with the Whisper word timings the
pipeline had for that audio in `cases.json`. Built once by
`scripts/experiments/character-corpus.ts` from the 14 Kokoro clips in a read-only copy of
the main checkout's manifest on 2026-12-12; the six longest were split at their longest
pause near the middle (a word straddling the cut belongs to both halves). `from` names
the source clip and the slice of it.

The timings are what the pipeline really had, faults included: some Whisper words are
1 ms long or stacked on one instant (`s14`). That is the condition a mouth track meets
in a real run, so they were not cleaned.

Scored by `scripts/experiments/character.ts`, in `bun run check` through
`test/scripts/character-corpus.test.ts`. No model, no labels by hand: the mouth is
measured against the audio's own loudness. That makes the envelope baseline's number
nearly true by construction — the corpus is a regression gate for it and a fair
yardstick only for a provider that does NOT read loudness (Rhubarb).
