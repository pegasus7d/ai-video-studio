import { expect, test } from "bun:test";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { envelope, scoreMouths } from "../../scripts/experiments/character.ts";

/**
 * Corpus `character` as a gate (plan 07 §3.2, slice S11): 20 real narrated sentences,
 * the loudness-envelope mouth scored against the audio. Exact, no model, seconds.
 * A sentence passes when the mouth's best alignment with loudness and its median lag
 * behind each voiced onset are both within 2 frames.
 */
const hasFfmpeg = await resolveFfmpeg().then(() => true, () => false);

(hasFfmpeg ? test : test.skip)("the envelope mouth lags its narration by ≤ 2 frames on ≥ 18 of 20 sentences", async () => {
  const rows = await scoreMouths(envelope(true));
  expect(rows).toHaveLength(20);
  expect(rows.filter((r) => r.pass).length).toBeGreaterThanOrEqual(18);
}, 120_000);
