import { describe, expect, test } from "bun:test";
import { loadBlocks } from "@core/block.ts";
import type { Element } from "@core/timeline-elements.ts";
import { bakedFor } from "@shared/composition/v2-bake.ts";
import { paramsOf } from "@shared/composition/v2-blocks.ts";
import type { CameraPath, LandmarkTracks, TrackFrame } from "@shared/tracks.ts";

/**
 * World lock (plan 07 §4.7, S14): a baked effect lives in the scene, not on the screen.
 * The bake runs in the coordinates of the frame where the effect starts; each film
 * frame's camera transform carries the result to the screen, and a hand seen on the
 * screen is carried back into the scene before the bake reads it.
 */
type BlockEl = Extract<Element, { kind: "block" }>;
const block = loadBlocks().get("star-particles")!;
const FPS = 30;
const el = (tracks: Record<string, string>): BlockEl => ({
  id: "e", kind: "block", blockId: "star-particles", params: { count: 40 }, sync: {}, tracks, tracksInMs: 0,
  startMs: 0, durationMs: 1000, frame: { x: 0, y: 0, w: 1, h: 1 }, motion: [], z: 10,
});
const bake = (e: BlockEl, read: (id: string) => unknown) => bakedFor(e, block, paramsOf(e, block), 1000, FPS, read)!.xy;

/** A camera panning right: the scene slides left by 0.1 of the width a second. */
const pan = (lostAfterMs = Infinity): CameraPath => ({
  fps: 10, width: 320, height: 180,
  frames: Array.from({ length: 11 }, (_, i) => (i * 100 > lostAfterMs
    ? { tMs: i * 100, status: "unresolved" as const, reason: "matches do not fit one plane" }
    : { tMs: i * 100, status: "measured" as const, anchorMs: 0, anchorToFrame: [[1, 0, -0.01 * i], [0, 1, 0], [0, 0, 1]] })),
});
const hand = (tMs: number, x: number, y: number): TrackFrame => ({ tMs, status: "measured", hands: [{
  side: "R", sideFrom: "model", score: 1, points: Array.from({ length: 21 }, () => [x, y] as [number, number]) }] });
const handTrack = (at: (tMs: number) => [number, number]): LandmarkTracks => ({ fps: 10, width: 320, height: 180,
  frames: Array.from({ length: 11 }, (_, i) => hand(i * 100, ...at(i * 100))) });
const xs = (pts: number[]) => pts.filter((_, j) => j % 2 === 0);
const ys = (pts: number[]) => pts.filter((_, j) => j % 2 === 1);
const close = (a: number[], b: number[]) => a.every((v, j) => Math.abs(v - b[j]!) <= 2e-4);

describe("an effect that follows the camera", () => {
  test("with no hand, every star slides with the scene: the screen-space bake moved by the pan", () => {
    const plain = bake(el({}), () => undefined);
    const locked = bake(el({ scene: "camera-0" }), () => pan());
    for (const k of [0, 15, 29]) {
      expect(close(xs(locked[k]!), xs(plain[k]!).map((x) => x - (0.1 * k) / FPS))).toBe(true);
      expect(close(ys(locked[k]!), ys(plain[k]!))).toBe(true);
    }
  });

  test("a hand still in the scene (moving on screen with the pan) scatters what a still hand does with no pan", () => {
    const still = bake(el({ hand: "hand" }), () => handTrack(() => [0.5, 0.5]));
    const read = (id: string) => (id === "hand" ? handTrack((t) => [0.5 - (0.1 * t) / 1000, 0.5]) : pan());
    const locked = bake(el({ hand: "hand", scene: "camera-0" }), read);
    for (const k of [0, 10, 29]) expect(close(xs(locked[k]!), xs(still[k]!).map((x) => x - (0.1 * k) / FPS))).toBe(true);
  });

  test("where the camera is lost, the stars hold the last place it was seen", () => {
    const plain = bake(el({}), () => undefined);
    const locked = bake(el({ scene: "camera-0" }), () => pan(500));
    expect(close(xs(locked[29]!), xs(plain[29]!).map((x) => x - 0.05))).toBe(true);
  });

  test("with no camera path the effect is drawn in screen space, as before", () => {
    expect(bake(el({}), () => undefined)).toEqual(bake(el({ hand: "hand" }), () => handTrack(() => [5, 5])));
  });
});
