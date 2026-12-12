import { z } from "zod";
import type { LandmarkTracks } from "@shared/tracks.ts";

/**
 * The `track` corpus (plan 07 §4.8): its file format and the pure half of its scorer.
 * Coordinates are fractions of the frame as seen, as the tracks are. No model here.
 */
const Pt = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]);

export const TrackCorpus = z.strictObject({
  cases: z.array(z.strictObject({
    id: z.string().regex(/^[a-z0-9-]+$/u),
    /** Under `evals/track/`. */
    clip: z.string().min(1),
    /** What this clip is meant to break (§4.8): a fist, fast motion, a pan … */
    breaks: z.string().min(1),
    sha256: z.string().regex(/^[0-9a-f]{64}$/u).optional(),
    /** Absent only on an owner's slot. */
    source: z.strictObject({
      url: z.string(), licence: z.string(), author: z.string(), changes: z.string(),
    }).optional(),
    /** `owner`: plan 07 §10 Q2 is open; the clip and its labels are the owner's to add. */
    awaiting: z.literal("owner").optional(),
    labels: z.strictObject({
      by: z.string(),
      points: z.array(z.strictObject({ tMs: z.number().int().nonnegative(), wrist: Pt, index: Pt })).default([]),
      masks: z.array(z.strictObject({ tMs: z.number().int().nonnegative(), polygon: z.array(Pt).min(3) })).default([]),
      /** Cut times, ms, where they were checked by eye; absent means not checked, not "none". */
      cuts: z.array(z.number().int().nonnegative()).optional(),
    }).optional(),
  })),
});
export type TrackCorpus = z.infer<typeof TrackCorpus>;
export type PointLabel = { readonly tMs: number; readonly wrist: readonly [number, number]; readonly index: readonly [number, number] };

/**
 * Index-fingertip error against one label, as a fraction of the frame WIDTH (the
 * gate's unit, §3.2). The hand scored is the one whose wrist is nearest the labelled
 * wrist, so a wrong left/right call is not double-counted as a position error.
 * A frame that resolved no hand is a miss — reported apart, never an error of 0.
 */
export function pointError(tracks: LandmarkTracks, label: PointLabel): { found: false } | { found: true; error: number } {
  const half = 500 / tracks.fps;
  const frame = tracks.frames.reduce<LandmarkTracks["frames"][number] | undefined>((best, f) =>
    Math.abs(f.tMs - label.tMs) <= half && (best === undefined || Math.abs(f.tMs - label.tMs) < Math.abs(best.tMs - label.tMs)) ? f : best, undefined);
  if (frame === undefined || frame.hands.length === 0) return { found: false };
  const aspect = tracks.height / tracks.width;
  const dist = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * aspect);
  const hand = frame.hands.reduce((a, b) => (dist(a.points[0]!, label.wrist) <= dist(b.points[0]!, label.wrist) ? a : b));
  return { found: true, error: Math.round(dist(hand.points[8]!, label.index) * 1e6) / 1e6 };
}

/** IoU of a grey mask (≥ 128 is person) with a labelled polygon, at pixel centres. */
export function maskIoU(mask: Uint8Array, w: number, h: number, polygon: ReadonlyArray<readonly [number, number]>): number {
  let inter = 0, union = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = mask[y * w + x]! >= 128;
      const b = inside((x + 0.5) / w, (y + 0.5) / h, polygon);
      if (a && b) inter++;
      if (a || b) union++;
    }
  }
  return union === 0 ? 1 : inter / union;
}

/** IoU of two grey masks of one size: provider agreement, or a frame against the next. */
export function masksIoU(a: Uint8Array, b: Uint8Array): number {
  let inter = 0, union = 0;
  for (let i = 0; i < a.length; i++) {
    const p = a[i]! >= 128, q = b[i]! >= 128;
    if (p && q) inter++;
    if (p || q) union++;
  }
  return union === 0 ? 1 : inter / union;
}

function inside(x: number, y: number, poly: ReadonlyArray<readonly [number, number]>): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!, [xj, yj] = poly[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Found cuts against labelled ones, a hit within one frame; each found cut hits at most one label. */
export function cutScore(found: ReadonlyArray<number>, labelled: ReadonlyArray<number>, fps: number): { hits: number; missed: number; extra: number } {
  const free = [...found];
  let hits = 0;
  for (const l of labelled) {
    const i = free.findIndex((f) => Math.abs(f - l) <= 1000 / fps);
    if (i >= 0) { hits++; free.splice(i, 1); }
  }
  return { hits, missed: labelled.length - hits, extra: free.length };
}

export const median = (xs: ReadonlyArray<number>): number => {
  if (xs.length === 0) return Number.NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
