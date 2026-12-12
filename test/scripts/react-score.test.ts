import { describe, expect, test } from "bun:test";
import { reactScore } from "@scripts/experiments/react-score.ts";
import type { LandmarkTracks, TrackFrame } from "@shared/tracks.ts";

/**
 * The `react` corpus's scorer (plan 07 §3.2, S13), with no model: placed where
 * `read_tracks` says the arm reaches, does the effect fire within ±3 frames of the
 * labelled reach, and have the stars that were inside the radius left it 10 frames on?
 */
const hand = (x: number): TrackFrame["hands"][number] =>
  ({ side: "R", sideFrom: "pose", score: 1, points: Array.from({ length: 21 }, (): [number, number] => [x, 0.5]) });
/** No hand until `fromMs`, then one held at the middle; 10 samples a second. */
const tracks = (fromMs: number): LandmarkTracks => ({ fps: 10, width: 320, height: 180,
  frames: Array.from({ length: 40 }, (_, i): TrackFrame => (i * 100 < fromMs
    ? { tMs: i * 100, status: "unresolved", reason: "no hand", hands: [] }
    : { tMs: i * 100, status: "measured", hands: [hand(0.5)] })) });

describe("reactScore", () => {
  test("placed at the labelled reach, it fires on it and clears the radius", () => {
    const s = reactScore(tracks(1500), { placedMs: 1500, labelMs: 1500, fps: 30 });
    expect(s.errorFrames).toBe(0);
    expect(s.inside).toBeGreaterThan(0);
    expect(s.left).toBe(1);
  });

  test("placed 300 ms late, it misses the label by 9 frames", () => {
    expect(reactScore(tracks(1500), { placedMs: 1800, labelMs: 1500, fps: 30 }).errorFrames).toBe(9);
  });

  test("no hand in the window never fires", () => {
    expect(reactScore(tracks(9999), { placedMs: 500, labelMs: 600, fps: 30 }).fireMs).toBeUndefined();
  });
});
