import { describe, expect, test } from "bun:test";
import { MAX_WIDTH, MIN_WIDTH, clampWidth, loadWidth, saveWidth } from "@/lib/sidebar-width";

/**
 * The rail's width is the person's, and it survives a reload.
 *
 * Titles are long — "The last climb of Mallory and Irvine" is cut to "The last climb
 * of Mallory a…" at 260px — so widening is not decoration, it is how the list becomes
 * readable. A width that reset on every reload would be worse than a fixed one: you
 * would set it repeatedly and never keep it.
 */
describe("the limits", () => {
  test("too narrow is clamped, so the rail cannot be dragged out of existence", () => {
    expect(clampWidth(20)).toBe(MIN_WIDTH);
    expect(clampWidth(-500)).toBe(MIN_WIDTH);
  });

  test("too wide is clamped, so the film is never squeezed off the screen", () => {
    expect(clampWidth(5000)).toBe(MAX_WIDTH);
  });

  test("a sensible width passes through untouched", () => {
    expect(clampWidth(320)).toBe(320);
  });

  test("the minimum still fits a readable title", () => {
    expect(MIN_WIDTH).toBeGreaterThanOrEqual(200);
  });
});

describe("remembering it", () => {
  test("what was saved comes back", () => {
    saveWidth(344);
    expect(loadWidth()).toBe(344);
  });

  test("a stored width that is absurd is clamped on the way out, not trusted", () => {
    localStorage.setItem("avs.sidebar.width", "9999");
    expect(loadWidth()).toBe(MAX_WIDTH);
  });

  test("nothing stored gives the default, not NaN", () => {
    localStorage.removeItem("avs.sidebar.width");
    expect(Number.isFinite(loadWidth())).toBe(true);
  });

  test("rubbish in storage does not crash the rail", () => {
    localStorage.setItem("avs.sidebar.width", "not a number");
    expect(Number.isFinite(loadWidth())).toBe(true);
  });
});
