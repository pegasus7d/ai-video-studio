import { describe, expect, test } from "bun:test";
import type { TimelineV2 } from "@core/timeline.ts";
import { landed, scaleFor, zoomView } from "@shared/demo-zoom.ts";
import { checkDemo } from "@shared/film-check/demo.ts";

/**
 * The geometry a demo zoom is held to (plan 07 §4.2, [HF §B]): at the hold, the
 * thing clicked is within 2 % of the centre of the frame — or the check says it is
 * not, by how much, and what to change.
 */
describe("a focus zoom's view", () => {
  test("a point in the middle of the screen lands exactly on centre", () => {
    const p = { x: 0.4, y: 0.6 };
    const at = landed(p, zoomView(p, 1.8));
    expect(at.x).toBeCloseTo(0.5, 6);
    expect(at.y).toBeCloseTo(0.5, 6);
  });

  test("the screen never leaves the frame: a corner target is clamped, and lands off centre", () => {
    const p = { x: 0.03, y: 0.04 };
    const v = zoomView(p, 2);
    expect(v.x).toBeLessThanOrEqual(0);
    expect(v.x).toBeGreaterThanOrEqual(1 - v.scale);
    expect(landed(p, v).x).toBeCloseTo(0.06, 6);
  });
});

describe("how far a zoom goes", () => {
  test("a target 20 % from the edge gets the zoom that centres it, 2.5x", () => {
    const p = { x: 0.2, y: 0.5 };
    expect(scaleFor(p, 1.8)).toBeCloseTo(2.5, 6);
    expect(landed(p, zoomView(p, scaleFor(p, 1.8))).x).toBeCloseTo(0.5, 6);
  });
  test("a target the base zoom already centres keeps it", () => {
    expect(scaleFor({ x: 0.4, y: 0.45 }, 1.8)).toBe(1.8);
  });
  test("a target no zoom up to 3x can centre keeps the base, and the rule reports it", () => {
    expect(scaleFor({ x: 0.05, y: 0.5 }, 1.8)).toBe(1.8);
  });
});

const block = (id: string, blockId: string, params: Record<string, number>) => ({
  id, kind: "block" as const, blockId, params, sync: {}, tracks: blockId === "focus-zoom" ? { screen: "s" } : {},
  startMs: 0, durationMs: 3000, z: blockId === "focus-zoom" ? 0 : 5, frame: { x: 0, y: 0, w: 1, h: 1 }, motion: [],
});
const film = (elements: ReturnType<typeof block>[]): TimelineV2 => ({
  version: 2, canvas: { width: 1280, height: 720, fps: 30 }, assets: { s: "x.png" }, audio: [],
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 3000, overlays: [],
    shots: [{ id: "step-1", startMs: 0, durationMs: 3000, elements, transitionIn: { kind: "cut", durationMs: 80 } }],
    captions: { cues: [], style: "plain", groupWords: 4, placement: "bottom" },
  }],
});

describe("zoom_off_target", () => {
  test("a corner target at 2x is reported with how far off it lands", () => {
    const [f] = checkDemo(film([block("z", "focus-zoom", { targetX: 0.03, targetY: 0.5, scale: 2 })]));
    expect(f?.rule).toBe("zoom_off_target");
    expect(f?.measured["offX"]).toBeCloseTo(0.44, 2);
    expect(f?.message).toContain("step-1");
  });
  test("a target the zoom can centre is silent", () => {
    expect(checkDemo(film([block("z", "focus-zoom", { targetX: 0.4, targetY: 0.3, scale: 1.8 })]))).toEqual([]);
  });
});

describe("cursor_size", () => {
  test("a cursor of 2 % of the frame is too small to follow; 5 % is not", () => {
    expect(checkDemo(film([block("c", "cursor", { size: 0.02 })])).map((f) => f.rule)).toEqual(["cursor_size"]);
    expect(checkDemo(film([block("c", "cursor", { size: 0.05 })]))).toEqual([]);
  });
  test("a cursor with no size is the block's default, which is in range", () => {
    expect(checkDemo(film([block("c", "cursor", {})]))).toEqual([]);
  });
});
