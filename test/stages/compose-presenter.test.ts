import { describe, expect, test } from "bun:test";
import type { TimelineV2 } from "@core/timeline.ts";
import { buildTimeline, type ComposeBeat, type ComposeInput } from "@stages/compose/build.ts";
import { withCharacter } from "@stages/compose/character.ts";
import { captionZone } from "@shared/composition/caption-zone.ts";
import { checkNarrator } from "@shared/film-check/narrator.ts";

/**
 * A presenter film (ADR 0026): each beat's talking clip plays where that beat's
 * narration does, over a still of the same portrait that holds between beats, beside
 * the captions and never under them — on a 16:9 film and a 9:16 short alike.
 */
const beat = (index: number, over: Partial<ComposeBeat> = {}): ComposeBeat => ({
  index, text: `beat ${index} sunlight enters the atmosphere`, audioAsset: `nar-${index}`, audioDurationMs: 1000, imageAsset: `img-${index}`,
  words: [{ word: "sunlight", startMs: 0, endMs: 400 }, { word: "enters", startMs: 400, endMs: 900 }],
  mouth: [[0, 0], [100, 2], [500, 0]],
  clipAsset: `narrator-${String(index).padStart(4, "0")}`,
  ...over,
});
const input = (width: number, height: number, over: Partial<ComposeInput> = {}): ComposeInput => ({
  canvas: { width, height, fps: 30 }, leadInMs: 300,
  assets: { "nar-0": "0.wav", "nar-1": "1.wav", "img-0": "0.png", "img-1": "1.png",
    "narrator-0000": "c0.mp4", "narrator-0001": "c1.mp4", "narrator-still": "still.png" },
  beats: [beat(0), beat(1)],
  character: "presenter",
  ...over,
});
const film = (i: ComposeInput): TimelineV2 => {
  const t = withCharacter(buildTimeline(i), i);
  if (t.version !== 2) throw new Error("expected v2");
  return t;
};

describe("withCharacter, presenter", () => {
  test("a still of the portrait under the whole film, and no drawn rig", () => {
    const seg = film(input(1920, 1080)).segments[0]!;
    const still = seg.overlays.find((o) => o.id === "narrator-still");
    expect(still?.kind).toBe("image");
    expect([still!.startMs, still!.durationMs]).toEqual([0, seg.durationMs]);
    expect(seg.overlays.some((o) => o.kind === "character")).toBe(false);
  });

  test("each beat's clip plays, silent, where its narration does, above the still", () => {
    const seg = film(input(1920, 1080)).segments[0]!;
    const clips = seg.overlays.filter((o) => o.kind === "video");
    expect(clips.map((c) => [c.id, c.startMs, c.durationMs])).toEqual([["narrator-0000", 300, 1000], ["narrator-0001", 1300, 1000]]);
    const still = seg.overlays.find((o) => o.id === "narrator-still")!;
    for (const c of clips) {
      if (c.kind !== "video") throw new Error("video");
      expect(c.keepAudio).toBe(false);
      expect(c.z).toBeGreaterThan(still.z);
      expect(c.frame).toEqual(still.frame);
    }
  });

  test("a cut beat takes its clip with it", () => {
    const seg = film(input(1920, 1080, { edits: { shots: { "shot-0001": { cut: true } }, captions: {} } as never })).segments[0]!;
    expect(seg.overlays.filter((o) => o.kind === "video").map((o) => o.id)).toEqual(["narrator-0000"]);
  });

  test("the film check judges the presenter as the narrator: one parked across the captions is reported", () => {
    const t = film(input(1080, 1920));
    const seg = t.segments[0]!;
    const wide = { x: 0.05, y: 0.6, w: 0.9, h: 0.3 };
    const moved = { ...t, segments: [{ ...seg, overlays: seg.overlays.map((o) => ({ ...o, frame: wide })) }] };
    expect(checkNarrator(moved).map((f) => f.rule)).toContain("caption_over_narrator");
  });

  for (const [w, h] of [[1920, 1080], [1080, 1920]] as const) {
    test(`${w}x${h}: a square presenter, beside the captions and never under them`, () => {
      const t = film(input(w, h));
      const seg = t.segments[0]!;
      const f = seg.overlays.find((o) => o.id === "narrator-still")!.frame;
      expect(f.w * w).toBeCloseTo(f.h * h, -1); // square in pixels, as the 512x512 clip is
      expect(f.w * w).toBeGreaterThanOrEqual(0.25 * Math.min(w, h)); // big enough to read a face
      const zone = captionZone(t.canvas, seg.captions.placement, seg.overlays);
      expect(zone.x + zone.width).toBeLessThanOrEqual(f.x * w);
      expect(zone.width).toBeGreaterThanOrEqual(0.4 * w);
      expect(checkNarrator(t)).toEqual([]);
    });
  }
});
