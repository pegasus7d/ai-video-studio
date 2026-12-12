import { describe, expect, test } from "bun:test";
import { driveFrames } from "@shared/character/drive.ts";

/**
 * The presenter's motion, a pure function of the mouth track, the clip length and a
 * seed (ADR 0026): what the LivePortrait sidecar keys onto its keypoints frame by frame.
 * The clip has to start and end on the still it sits beside, or the cut to it pops.
 */
const base = { fps: 25, durationMs: 4000, seed: 7, lipOpen: 100, blink: 30, swayDeg: 2 };

describe("driveFrames", () => {
  test("one value a frame, for every channel", () => {
    const d = driveFrames({ ...base, mouth: [[0, 0]] });
    for (const ch of [d.lip, d.blink, d.pitch, d.yaw, d.roll]) expect(ch).toHaveLength(100);
  });

  test("a shut mouth track never opens the lips", () => {
    expect(driveFrames({ ...base, mouth: [[0, 0]] }).lip.every((v) => v === 0)).toBe(true);
  });

  test("lips open with the level and close after it, reaching lipOpen at level 3", () => {
    const { lip } = driveFrames({ ...base, mouth: [[0, 0], [400, 3], [1600, 1], [2400, 0]] });
    expect(lip[5]).toBe(0);
    expect(lip[30]).toBeCloseTo(100, 0); // well inside the level-3 stretch
    expect(lip[50]).toBeCloseTo(100 / 3, 0); // level 1
    expect(lip[90]).toBeCloseTo(0, 1);
    // Eased, not snapped: the first open frame is part-way there.
    expect(lip[10]!).toBeGreaterThan(0);
    expect(lip[10]!).toBeLessThan(100);
  });

  test("blinks are seeded: the same seed, the same blinks; another seed, others", () => {
    const a = driveFrames({ ...base, durationMs: 20_000, mouth: [[0, 0]] }).blink;
    const b = driveFrames({ ...base, durationMs: 20_000, mouth: [[0, 0]] }).blink;
    const c = driveFrames({ ...base, durationMs: 20_000, seed: 8, mouth: [[0, 0]] }).blink;
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(Math.max(...a)).toBe(30);
    // A person blinks every few seconds: 20 s holds several, not dozens.
    const starts = a.filter((v, i) => v > 0 && (a[i - 1] ?? 0) === 0).length;
    expect(starts).toBeGreaterThanOrEqual(3);
    expect(starts).toBeLessThanOrEqual(10);
  });

  test("the head sways within swayDeg and is still at both ends of the clip", () => {
    const d = driveFrames({ ...base, durationMs: 8000, mouth: [[0, 0]] });
    for (const ch of [d.pitch, d.yaw, d.roll]) {
      expect(Math.max(...ch.map(Math.abs))).toBeLessThanOrEqual(2);
      expect(ch[0]).toBe(0);
      expect(Math.abs(ch.at(-1)!)).toBeLessThan(0.05);
    }
    expect(Math.max(...d.yaw.map(Math.abs))).toBeGreaterThan(0.5);
  });

  test("no blink in the first or last frames, so the clip meets the still with eyes open", () => {
    for (let seed = 0; seed < 20; seed++) {
      const { blink } = driveFrames({ ...base, seed, durationMs: 3000, mouth: [[0, 0]] });
      expect(blink.slice(0, 5).every((v) => v === 0)).toBe(true);
      expect(blink.slice(-5).every((v) => v === 0)).toBe(true);
    }
  });
});
