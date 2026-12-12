import { describe, expect, test } from "bun:test";
import { handSummary } from "@shared/tracks-summary.ts";
import type { TrackFrame } from "@shared/tracks.ts";

/** A body facing the camera: shoulders 0.2 apart at y 0.4, the right wrist where asked. */
function body(wrist: [number, number]): [number, number, number][] {
  const pose = Array.from({ length: 33 }, () => [0.5, 0.5, 0.9] as [number, number, number]);
  pose[11] = [0.6, 0.4, 0.9]; // left shoulder (the person's left is the image's right)
  pose[12] = [0.4, 0.4, 0.9]; // right shoulder
  pose[16] = [wrist[0], wrist[1], 0.9];
  return pose;
}
const hand = (x: number, y: number) => ({
  side: "R" as const, sideFrom: "pose" as const, score: 0.9,
  points: Array.from({ length: 21 }, () => [x, y] as [number, number]),
});
const seen = (tMs: number, wrist: [number, number] = [0.4, 0.6]): TrackFrame =>
  ({ tMs, status: "measured", hands: [hand(...wrist)], pose: body(wrist) });
const lost = (tMs: number): TrackFrame => ({ tMs, status: "unresolved", reason: "no hand found", hands: [] });

/** What `read_tracks` tells a director: where the hands are when, and the reach moments. */
describe("handSummary", () => {
  test("the share measured is frames with a hand over frames sampled", () => {
    const s = handSummary([seen(0), lost(100), seen(200), seen(300)], 10);
    expect(s.measured).toBe(0.75);
  });

  test("a hand seen, lost for a second, then seen again is two spans, not one", () => {
    const frames = [0, 100, 200, 300].map((t) => seen(t))
      .concat([400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300].map(lost))
      .concat([1400, 1500].map((t) => seen(t)));
    expect(handSummary(frames, 10).spans).toEqual([{ fromMs: 0, toMs: 400 }, { fromMs: 1400, toMs: 1600 }]);
  });

  test("a one-sample gap does not split a span: a blink is not a disappearance", () => {
    const frames = [seen(0), seen(100), lost(200), seen(300)];
    expect(handSummary(frames, 10).spans).toEqual([{ fromMs: 0, toMs: 400 }]);
  });

  test("an arm reaching out past twice the shoulder width is a reach, at its farthest frame", () => {
    const near: [number, number] = [0.4, 0.6];
    const frames = [seen(0, near), seen(100, [0.2, 0.3]), seen(200, [0.0, 0.2]), seen(300, [0.2, 0.3]), seen(400, near)];
    expect(handSummary(frames, 10).reaches).toEqual([{ tMs: 200, side: "R" }]);
  });

  test("a hand held near the body never reaches", () => {
    expect(handSummary([0, 100, 200].map((t) => seen(t)), 10).reaches).toEqual([]);
  });
});
