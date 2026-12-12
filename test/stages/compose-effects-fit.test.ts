import { describe, expect, test } from "bun:test";
import { loadBlocks } from "@core/block.ts";
import { ClipOp } from "@core/clip-ops.ts";
import type { TimelineV2 } from "@core/timeline.ts";
import type { Element } from "@core/timeline-elements.ts";
import { buildFootage } from "@stages/compose/footage.ts";
import { bakedFor } from "@shared/composition/v2-bake.ts";
import { paramsOf } from "@shared/composition/v2-blocks.ts";
import { withEffects } from "@shared/effects.ts";
import type { LandmarkTracks, TrackFrame } from "@shared/tracks.ts";

/**
 * An effect on a clip that does not have the canvas's shape (the owner's first VFX render,
 * run_mxkcbh7q: a 1920x1080 clip on a 1080x1920 short). The stars must live on the
 * footage — not on the bars around it — and scatter where the hands are ON SCREEN.
 */
const canvas = { width: 1080, height: 1920, fps: 30 };
const film = buildFootage({ canvas, assets: { "clip-0000": "a.mp4" }, clips: [{ assetId: "clip-0000", durationMs: 3000, hasAudio: false }] });
const analysis = { "clip-0000": { landmarks: "l.json", matte: "m.mkv", size: { width: 1920, height: 1080 } } };
const edits = [ClipOp.parse({ op: "effect", block: "star-particles", clip: "clip-0000", fromMs: 0, seconds: 2, params: { count: 300, front: 0 } })];
/** The 16:9 clip, contained in a 9:16 canvas: full width, a band 0.316 of the height, centred. */
const BAND = { x: 0, y: (1 - 1080 / 1920 * (1080 / 1920)) / 2, w: 1, h: (1080 / 1920) * (1080 / 1920) };

type BlockEl = Extract<Element, { kind: "block" }>;
const block = loadBlocks().get("star-particles")!;
const hand = (tMs: number, x: number, y: number): TrackFrame => ({ tMs, status: "measured", hands: [{
  side: "R", sideFrom: "pose", score: 1, points: Array.from({ length: 21 }, () => [x, y] as [number, number]) }] });

describe("an effect on a clip that is not the canvas's shape", () => {
  test("V1: every layer of the effect is confined to the clip's rectangle on screen, not the bars", () => {
    const t = withEffects(film, edits, analysis) as TimelineV2;
    const layers = t.segments[0]!.overlays;
    expect(layers).toHaveLength(3);
    for (const e of layers) {
      expect(e.frame.x).toBeCloseTo(BAND.x, 4);
      expect(e.frame.y).toBeCloseTo(BAND.y, 4);
      expect(e.frame.w).toBeCloseTo(BAND.w, 4);
      expect(e.frame.h).toBeCloseTo(BAND.h, 4);
    }
  });

  test("V2: stars near a hand reaching in move measurably more than stars far from it, in canvas coordinates", () => {
    const t = withEffects(film, edits, analysis) as TimelineV2;
    const e = t.segments[0]!.overlays[0] as BlockEl;
    // A hand at clip (0.75, 0.3) from 0.5 s on — on screen, inside the band, not at canvas y 0.3.
    const tracks: LandmarkTracks = { fps: 10, width: 1920, height: 1080,
      frames: Array.from({ length: 30 }, (_, i) => (i < 5
        ? { tMs: i * 100, status: "unresolved", reason: "no hand", hands: [] } : hand(i * 100, 0.75, 0.3))) };
    const xy = bakedFor(e, block, paramsOf(e, block), e.durationMs, canvas.fps, () => tracks)!.xy;
    const onCanvas = (f: number, i: number): [number, number] =>
      [e.frame.x + xy[f]![2 * i]! * e.frame.w, e.frame.y + xy[f]![2 * i + 1]! * e.frame.h];
    const handOnCanvas: [number, number] = [BAND.x + 0.75 * BAND.w, BAND.y + 0.3 * BAND.h];
    const reach = 15;
    const moved = (i: number) => Math.hypot(onCanvas(reach + 10, i)[0] - onCanvas(reach - 1, i)[0], onCanvas(reach + 10, i)[1] - onCanvas(reach - 1, i)[1]);
    const dist = (i: number) => Math.hypot(onCanvas(reach - 1, i)[0] - handOnCanvas[0], onCanvas(reach - 1, i)[1] - handOnCanvas[1]);
    const ids = Array.from({ length: 300 }, (_, i) => i);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
    const near = ids.filter((i) => dist(i) < 0.06);
    const far = ids.filter((i) => dist(i) > 0.3);
    expect(near.length).toBeGreaterThan(3);
    // Near stars are thrown at least a few per cent of the canvas width; far ones only sway.
    expect(mean(near.map(moved))).toBeGreaterThan(0.03);
    expect(mean(near.map(moved))).toBeGreaterThan(5 * mean(far.map(moved)));
  });

  test("V2: every hand in view pushes, not only the surest one", () => {
    const t = withEffects(film, edits, analysis) as TimelineV2;
    const e = t.segments[0]!.overlays[0] as BlockEl;
    const two = (tMs: number): TrackFrame => ({ tMs, status: "measured", hands: [
      { side: "R", sideFrom: "pose", score: 0.9, points: Array.from({ length: 21 }, () => [0.2, 0.5] as [number, number]) },
      { side: "L", sideFrom: "pose", score: 0.6, points: Array.from({ length: 21 }, () => [0.8, 0.5] as [number, number]) }] });
    const tracks: LandmarkTracks = { fps: 10, width: 1920, height: 1080, frames: Array.from({ length: 30 }, (_, i) => two(i * 100)) };
    const xy = bakedFor(e, block, paramsOf(e, block), e.durationMs, canvas.fps, () => tracks)!.xy;
    const r = Number(paramsOf(e, block)["radius"]);
    const insideAt = (f: number, cx: number) => Array.from({ length: 300 }, (_, i) => i)
      .filter((i) => Math.hypot(xy[f]![2 * i]! - cx, xy[f]![2 * i + 1]! - 0.5) < r * 0.8).length;
    // Ten frames in, both hands have cleared a hole round themselves.
    expect(insideAt(10, 0.2)).toBe(0);
    expect(insideAt(10, 0.8)).toBe(0);
  });

  test("V3: a footage clip is drawn over a blurred fill of itself, not black bars", async () => {
    const v = film.segments[0]!.shots[0]!.elements[0]!;
    expect(v.kind === "video" && v.fit).toBe("blur");
    // The page: the clip contained, over a blurred cover of the same frame (both swapped per frame).
    const { toCompositionV2 } = await import("@shared/composition/v2.ts");
    const html = toCompositionV2(film, { assetBase: "file:///tmp" });
    expect(html).toContain('<img class="vid bg" alt="" /><img class="vid fit-contain" alt="" />');
  });
});
