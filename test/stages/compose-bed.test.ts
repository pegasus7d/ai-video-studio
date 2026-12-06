import { describe, expect, test } from "bun:test";
import { buildTimeline } from "@stages/compose/build.ts";

/**
 * The bed reaches the film.
 *
 * `film_silent` fired on six of eight real films, and the IR has had
 * `role: "music"` since it was written — nothing ever produced one. A bed is
 * one track under the whole film, not one per beat: cutting it at every image
 * change is exactly what makes a bed sound stitched.
 */
const beats = [
  { index: 0, text: "one", audioAsset: "nar-0000", audioDurationMs: 2000,
    imageAsset: "img-0000", words: [] },
  { index: 1, text: "two", audioAsset: "nar-0001", audioDurationMs: 3000,
    imageAsset: "img-0001", words: [] },
];
const assets = {
  "nar-0000": "a.wav", "nar-0001": "b.wav",
  "img-0000": "a.png", "img-0001": "b.png",
  bed: "bed.wav",
};

describe("with a bed", () => {
  const t = buildTimeline({
    canvas: { width: 1920, height: 1080, fps: 30 }, beats, assets,
    bed: { assetId: "bed", gainDb: -17 },
  });

  test("the film has a music track as well as its narration", () => {
    expect(t.audio.filter((a) => a.role === "music")).toHaveLength(1);
    expect(t.audio.filter((a) => a.role === "narration")).toHaveLength(2);
  });

  test("one bed, starting at zero, under the whole film", () => {
    const bed = t.audio.find((a) => a.role === "music");
    expect(bed?.startMs).toBe(0);
  });

  test("at the gain it was given, which is far under the voice", () => {
    expect(t.audio.find((a) => a.role === "music")?.gainDb).toBe(-17);
  });
});

describe("without one", () => {
  test("the film is exactly what it was before, so nothing already working changed", () => {
    const t = buildTimeline({ canvas: { width: 1920, height: 1080, fps: 30 }, beats, assets });
    expect(t.audio.every((a) => a.role === "narration")).toBe(true);
    expect(t.audio).toHaveLength(2);
  });
});
