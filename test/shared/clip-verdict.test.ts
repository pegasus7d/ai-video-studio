import { describe, expect, test } from "bun:test";
import { clipVerdict } from "@shared/cinemagraph.ts";
import { BORDERLINE, CLIP_CHECK_SET } from "../fixtures/clip-check-set.ts";

/**
 * The thresholds against the 13 clips labelled by eye (ADR 0031, addendum): the first
 * check dropped gentle mist, lava and smoke as still and kept a lava that turned purple.
 */
describe("the clip check on the labelled set", () => {
  for (const c of CLIP_CHECK_SET.filter((c) => c.clip !== BORDERLINE)) {
    test(`${c.clip}: ${c.label}`, () => {
      expect(clipVerdict(c) === undefined ? "keep" : "drop").toBe(c.label);
    });
  }

  test("the borderline clip is kept, not fitted: its shimmer measures as much as the mist", () => {
    const c = CLIP_CHECK_SET.find((c) => c.clip === BORDERLINE)!;
    expect(c.label).toBe("drop");
    expect(clipVerdict(c)).toBeUndefined();
  });

  test("each kind of drop says why", () => {
    expect(clipVerdict({ movingArea: 0.01, drift: 0, colourDrift: 0 })).toBe("almost nothing moved (1 %)");
    expect(clipVerdict({ movingArea: 1, drift: 36.7, colourDrift: 10.7 })).toBe("the picture changed");
    expect(clipVerdict({ movingArea: 1, drift: 8.6, colourDrift: 9.2 })).toBe("the colour changed");
  });
});
