import { describe, expect, test } from "bun:test";
import { buildTimeline } from "@stages/compose/build.ts";
import { withAnimation } from "@stages/compose/animate.ts";
import { withParallax } from "@stages/compose/parallax.ts";

/**
 * An animated beat that is also overlong (motion A splits it into moves): the i2v clip
 * must span the whole beat. Matched on the beat's id alone, it sat on the first move and
 * the long beat jumped from the clip back to the still for the rest of its narration.
 */
const canvas = { width: 1920, height: 1080, fps: 30 };
const beat = (index: number, ms: number, anim = false) => ({
  index, text: "t", audioAsset: `nar-${index}`, audioDurationMs: ms, imageAsset: `img-${index}`,
  words: [{ word: "w", startMs: 0, endMs: 400 }],
  ...(anim ? { animation: { assetId: `anim-${index}`, durationMs: 5000 } } : {}),
});
const assets = { "nar-0": "a.wav", "img-0": "a.png", "anim-0": "a.mp4", "nar-1": "b.wav", "img-1": "b.png" };
const input = { canvas, assets, beats: [beat(0, 12_200, true), beat(1, 12_200)] };
const film = withAnimation(buildTimeline(input), input);
const shots = film.version === 2 ? film.segments[0]!.shots : [];

describe("an i2v clip on an overlong beat", () => {
  test("spans every sub-shot: the animated beat is one shot, its clip the whole length", () => {
    const animated = shots.filter((s) => s.id.startsWith("shot-0000"));
    expect(animated.map((s) => [s.id, s.startMs, s.durationMs])).toEqual([["shot-0000", 0, 12_200]]);
    const clip = animated[0]!.elements.find((e) => e.kind === "video")!;
    expect(clip.startMs + clip.durationMs).toBe(12_200);
    // and the still under it lasts the beat too, so nothing shows through at the end.
    expect(animated[0]!.elements.find((e) => e.kind === "image")!.durationMs).toBe(12_200);
  });

  test("a beat with no clip keeps its moves", () => {
    expect(shots.filter((s) => s.id.startsWith("shot-0001")).length).toBeGreaterThan(1);
  });

  test("narration and the film's length are untouched", () => {
    expect(film.segments[0]!.durationMs).toBe(24_400);
    expect(film.audio.map((a) => a.startMs)).toEqual([0, 12_200]);
  });

  test("parallax leaves an animated beat alone (its still is under the clip) and layers the rest", () => {
    const layered = withParallax(film, { "img-0": { foreground: "img-0", background: "img-0" }, "img-1": { foreground: "img-1", background: "img-1" } });
    const els = layered.version === 2 ? layered.segments[0]!.shots.flatMap((s) => s.elements) : [];
    const image = (id: string) => els.filter((e) => e.kind === "image" && e.assetId === id).map((e) => e.kind === "image" && e.parallax !== undefined);
    expect(image("img-0")).toEqual([false]);
    expect(image("img-1").every(Boolean)).toBe(true);
  });
});
