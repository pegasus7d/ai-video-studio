import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { cutScore, maskIoU, pointError, TrackCorpus } from "@scripts/experiments/track-score.ts";
import type { LandmarkTracks } from "@shared/tracks.ts";

/** A 200 × 100 frame; one right hand whose index tip is at (0.5, 0.5) at t = 0. */
const hand = { side: "R" as const, sideFrom: "pose" as const, score: 0.9,
  points: Array.from({ length: 21 }, (_, i) => (i === 8 ? [0.5, 0.5] : [0.4, 0.8]) as [number, number]) };
const tracks: LandmarkTracks = { fps: 10, width: 200, height: 100, frames: [
  { tMs: 0, status: "measured", hands: [hand] },
  { tMs: 100, status: "unresolved", reason: "no hand found", hands: [] },
] };
const label = (index: [number, number], tMs = 0) => ({ tMs, wrist: [0.4, 0.8] as [number, number], index });

/** The `track` corpus scorer (plan 07 §4.8): it must be right before any provider is judged by it. */
describe("pointError", () => {
  test("a label on the prediction scores 0", () => {
    expect(pointError(tracks, label([0.5, 0.5]))).toEqual({ found: true, error: 0 });
  });

  test("an error is a fraction of the frame WIDTH, also when the miss is vertical", () => {
    expect(pointError(tracks, label([0.52, 0.5]))).toEqual({ found: true, error: 0.02 });
    // 0.04 of a 100 px height is 4 px, which is 0.02 of the 200 px width.
    expect((pointError(tracks, label([0.5, 0.54])) as { error: number }).error).toBeCloseTo(0.02, 6);
  });

  test("an unresolved frame is a miss, never an error of zero", () => {
    expect(pointError(tracks, label([0.5, 0.5], 100))).toEqual({ found: false });
  });

  test("a label between samples is matched to the nearest one only within half a sample", () => {
    expect(pointError(tracks, label([0.5, 0.5], 40)).found).toBe(true);
    expect(pointError(tracks, label([0.5, 0.5], 400)).found).toBe(false);
  });
});

describe("maskIoU", () => {
  const w = 10, h = 10;
  const left = new Uint8Array(w * h).map((_, i) => (i % w < 5 ? 255 : 0));
  test("a polygon covering exactly the mask is 1", () => {
    expect(maskIoU(left, w, h, [[0, 0], [0.5, 0], [0.5, 1], [0, 1]])).toBe(1);
  });
  test("a polygon over the whole frame against half a frame is 0.5", () => {
    expect(maskIoU(left, w, h, [[0, 0], [1, 0], [1, 1], [0, 1]])).toBe(0.5);
  });
});

describe("cutScore", () => {
  test("a cut found within a frame is a hit; one found nowhere near a label is false", () => {
    expect(cutScore([2520, 4000], [2500], 30)).toEqual({ hits: 1, missed: 0, extra: 1 });
  });
  test("a labelled cut nobody found is missed", () => {
    expect(cutScore([], [2500], 30)).toEqual({ hits: 0, missed: 1, extra: 0 });
  });
  test("one found cut cannot hit two labels", () => {
    expect(cutScore([1000], [990, 1010], 30)).toEqual({ hits: 1, missed: 1, extra: 0 });
  });
});

describe("the corpus file", () => {
  const corpus = TrackCorpus.parse(JSON.parse(readFileSync("evals/track/cases.json", "utf8")));
  test("every case names its licence, or is the owner's slot", () => {
    for (const c of corpus.cases) expect(c.awaiting === "owner" || c.source !== undefined).toBe(true);
  });
  test("the owner's ten clips have a place, each named for what it is meant to break", () => {
    const owner = corpus.cases.filter((c) => c.awaiting === "owner");
    expect(owner).toHaveLength(10);
    expect(new Set(owner.map((c) => c.breaks)).size).toBe(10);
  });
});
