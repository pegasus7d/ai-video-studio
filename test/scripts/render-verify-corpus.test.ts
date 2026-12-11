import { expect, test } from "bun:test";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { score, tally } from "../../scripts/experiments/render-verify.ts";

/**
 * Corpus `render-verify` as a gate (plan 07 E7: exact, no model, seconds — so it runs
 * in `bun run check`). Eight seeded broken renders must all be caught and four good
 * ones must all pass. Baseline before verify_render existed: 1/8 (docs/experiments.md).
 */
const hasFfmpeg = await resolveFfmpeg().then(() => true, () => false);

(hasFfmpeg ? test : test.skip)("verify_render catches 8/8 seeded faults with 0/4 false alarms", async () => {
  const rows = await score();
  expect(tally(rows, "verify")).toEqual({ caught: 8, falseAlarms: 0 });
}, 240_000); // ~6 s alone; parallel builders + a render can make ffmpeg 10x slower
