import { describe, expect, test } from "bun:test";
import { demoGeometry } from "@scripts/eval-demo.ts";

/**
 * The `demo` corpus's exact half (plan 07 §3.2, E7): fifteen captured clicks in five
 * walkthroughs, through the demo fold, no model. Numbers in docs/experiments.md.
 *
 * The plan's gate is ≥ 90 % of clicks within 2 % of centre. Measured: 6/15 — the
 * other nine are sidebar and header targets that a zoom clamped to the screen cannot
 * centre at any scale up to 3x. Recorded as a miss, not tuned away; what this test
 * holds is that the number does not fall and that no miss is silent.
 */
const { clicks, p0 } = demoGeometry();
const FRAME_MS = 1000 / 30;

describe("the demo corpus, geometry", () => {
  test("every click lands on the start of its word, ± 1 frame", () => {
    for (const c of clicks) expect(c.syncErrMs).toBeLessThanOrEqual(FRAME_MS);
  });

  test("every click not within 2 % of centre is reported by zoom_off_target, and no centred one is", () => {
    for (const c of clicks) expect(c.flagged).toBe(!c.within);
  });

  test("at least the measured 6 of 15 are centred, and nothing is P0", () => {
    expect(clicks).toHaveLength(15);
    expect(clicks.filter((c) => c.within).length).toBeGreaterThanOrEqual(6);
    expect(p0).toBe(0);
  });
});
