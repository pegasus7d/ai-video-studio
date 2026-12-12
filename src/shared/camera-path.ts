import type { CameraPath } from "@shared/tracks.ts";

/**
 * Reading a `camera` path (plan 07 §4.7, S14): where a scene point seen at one moment
 * is on the screen at another. Everything is a 3×3 homography over fractions of the
 * frame; `fromTo(path, a, b)` carries a point seen at clip time `a` to clip time `b`.
 */
export type M3 = ReadonlyArray<ReadonlyArray<number>>;
export const IDENTITY: M3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

export function apply(h: M3, [x, y]: readonly [number, number]): [number, number] {
  const w = h[2]![0]! * x + h[2]![1]! * y + h[2]![2]!;
  return [(h[0]![0]! * x + h[0]![1]! * y + h[0]![2]!) / w, (h[1]![0]! * x + h[1]![1]! * y + h[1]![2]!) / w];
}

export function mul(a: M3, b: M3): M3 {
  return a.map((row) => [0, 1, 2].map((j) => row[0]! * b[0]![j]! + row[1]! * b[1]![j]! + row[2]! * b[2]![j]!));
}

export function invert(m: M3): M3 {
  const [[a, b, c], [d, e, f], [g, h, i]] = m as [[number, number, number], [number, number, number], [number, number, number]];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [[A, -(b * i - c * h), b * f - c * e], [B, a * i - c * g, -(a * f - c * d)], [C, -(a * h - b * g), a * e - b * d]]
    .map((r) => r.map((v) => v / det));
}

/** Anchor -> frame at clip time `tMs`: linear between two samples of one anchor; undefined when lost. */
export function anchorToFrameAt(path: CameraPath, tMs: number): { anchorMs: number; h: M3 } | undefined {
  const i = Math.min(path.frames.length - 1, Math.max(0, Math.floor((tMs * path.fps) / 1000)));
  const [a, b] = [path.frames[i], path.frames[i + 1]];
  if (a?.anchorToFrame === undefined || a.anchorMs === undefined) return undefined;
  if (b?.anchorToFrame === undefined || b.anchorMs !== a.anchorMs || tMs <= a.tMs) return { anchorMs: a.anchorMs, h: a.anchorToFrame };
  // ponytail: entry-wise blend; exact for translation, close for the small steps between samples.
  const w = Math.min(1, (tMs - a.tMs) / Math.max(1, b.tMs - a.tMs));
  return { anchorMs: a.anchorMs, h: a.anchorToFrame.map((r, y) => r.map((v, x) => v + w * (b.anchorToFrame![y]![x]! - v))) };
}

/** Scene point seen at `fromMs` -> where it is at `toMs`; undefined when either is lost or they span an anchor change. */
export function fromTo(path: CameraPath, fromMs: number, toMs: number): M3 | undefined {
  const [a, b] = [anchorToFrameAt(path, fromMs), anchorToFrameAt(path, toMs)];
  if (a === undefined || b === undefined || a.anchorMs !== b.anchorMs) return undefined;
  return mul(b.h, invert(a.h));
}
