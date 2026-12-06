import { describe, expect, test } from "bun:test";
import { kenBurnsTransform, mapPoint } from "@shared/composition/transform.ts";

/**
 * A Ken Burns rect, as a CSS transform that actually lands where it says.
 *
 * The first version was `translate(-x%, -y%) scale(1/w)`, and CSS applies a
 * transform list right to left — so the scale happens first and the translate then
 * moves the element by a percentage of its UNSCALED size. Every pan was therefore
 * short by the zoom factor: a rect at x = 0.5 on a 2x zoom moved half a frame
 * instead of a whole one. Nothing caught it because nothing has ever rendered this
 * HTML.
 *
 * `mapPoint` is the same arithmetic the browser does, so these tests check the
 * mapping rather than the string.
 */
const full = { x: 0, y: 0, w: 1, h: 1 };

describe("the rect fills the frame", () => {
  test("the whole image maps to the whole frame", () => {
    const t = kenBurnsTransform(full);
    expect(mapPoint(t, { x: 0, y: 0 }, 1920, 1080)).toEqual({ x: 0, y: 0 });
    expect(mapPoint(t, { x: 1920, y: 1080 }, 1920, 1080)).toEqual({ x: 1920, y: 1080 });
  });

  test("a centred half-size rect maps its own corners to the frame's", () => {
    // The case the old code got wrong: any rect with a non-zero origin.
    const r = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    const t = kenBurnsTransform(r);
    const topLeft = mapPoint(t, { x: 0.25 * 1920, y: 0.25 * 1080 }, 1920, 1080);
    expect(topLeft.x).toBeCloseTo(0, 3);
    expect(topLeft.y).toBeCloseTo(0, 3);
    const bottomRight = mapPoint(t, { x: 0.75 * 1920, y: 0.75 * 1080 }, 1920, 1080);
    expect(bottomRight.x).toBeCloseTo(1920, 3);
    expect(bottomRight.y).toBeCloseTo(1080, 3);
  });

  test("a rect in the corner maps there too", () => {
    const r = { x: 0.5, y: 0.5, w: 0.5, h: 0.5 };
    const t = kenBurnsTransform(r);
    const topLeft = mapPoint(t, { x: 960, y: 540 }, 1920, 1080);
    expect(topLeft.x).toBeCloseTo(0, 3);
    expect(topLeft.y).toBeCloseTo(0, 3);
  });

  test("the old order would have been wrong, which is why the order is asserted", () => {
    // scale before translate, written right to left: scale(s) translate(-x, -y).
    expect(kenBurnsTransform({ x: 0.5, y: 0, w: 0.5, h: 1 })).toMatch(/^scale\(.*\)\s*translate\(/u);
  });
});

describe("the string itself", () => {
  test("a full-frame rect is the identity, not a scale(1) nobody needs", () => {
    expect(kenBurnsTransform(full)).toBe("none");
  });

  test("percentages, so one transform works at any canvas size", () => {
    expect(kenBurnsTransform({ x: 0.25, y: 0, w: 0.5, h: 1 })).toContain("%");
  });
});
