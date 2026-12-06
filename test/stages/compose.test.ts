import { describe, expect, test } from "bun:test";
import { buildTimeline, type ComposeBeat } from "@stages/compose/build.ts";

const beat = (index: number, over: Partial<ComposeBeat> = {}): ComposeBeat => ({
  index, text: `beat ${index}`,
  audioAsset: `nar-${index}`, audioDurationMs: 1000,
  imageAsset: `img-${index}`,
  words: [{ word: "one", startMs: 0, endMs: 500 }, { word: "two", startMs: 500, endMs: 1000 }],
  ...over,
});

const assets = (n: number) =>
  Object.fromEntries([...Array(n).keys()].flatMap((i) => [
    [`nar-${i}`, `tts/${i}.wav`], [`img-${i}`, `image/${i}.png`],
  ]));

describe("buildTimeline", () => {
  test("produces a Timeline that validates against the IR schema", () => {
    expect(() => buildTimeline({
      canvas: { width: 1920, height: 1080, fps: 30 }, beats: [beat(0), beat(1)], assets: assets(2),
    })).not.toThrow();
  });

  test("lays shots end to end with no gap and no overlap", () => {
    const t = buildTimeline({
      canvas: { width: 1920, height: 1080, fps: 30 },
      beats: [beat(0, { audioDurationMs: 1500 }), beat(1, { audioDurationMs: 2500 })],
      assets: assets(2),
    });
    const shots = t.segments[0]?.shots ?? [];
    expect(shots.map((s) => [s.startMs, s.durationMs])).toEqual([[0, 1500], [1500, 2500]]);
    expect(t.segments[0]?.durationMs).toBe(4000);
  });

  test("shifts word timings from clip-relative to absolute", () => {
    const t = buildTimeline({
      canvas: { width: 1920, height: 1080, fps: 30 }, beats: [beat(0), beat(1)], assets: assets(2),
    });
    expect(t.segments[0]?.captions.map((c) => c.startMs)).toEqual([0, 500, 1000, 1500]);
  });

  test("clamps a word that overruns its clip, which would break cue ordering", () => {
    const t = buildTimeline({
      canvas: { width: 1920, height: 1080, fps: 30 },
      beats: [beat(0, { words: [{ word: "long", startMs: 0, endMs: 99_999 }] }), beat(1)],
      assets: assets(2),
    });
    expect(t.segments[0]?.captions[0]?.endMs).toBe(1000);
  });

  test("sorts by beat index rather than trusting arrival order", () => {
    const t = buildTimeline({
      canvas: { width: 1920, height: 1080, fps: 30 }, beats: [beat(1), beat(0)], assets: assets(2),
    });
    expect(t.segments[0]?.shots.map((s) => s.assetId)).toEqual(["img-0", "img-1"]);
  });

  test("gives each beat its own narration track at the right offset", () => {
    const t = buildTimeline({
      canvas: { width: 1920, height: 1080, fps: 30 }, beats: [beat(0), beat(1)], assets: assets(2),
    });
    expect(t.audio.map((a) => a.startMs)).toEqual([0, 1000]);
  });

  test("is deterministic for the same input", () => {
    const input = { canvas: { width: 1920, height: 1080, fps: 30 }, beats: [beat(0), beat(1)], assets: assets(2) };
    expect(buildTimeline(input)).toEqual(buildTimeline(input));
  });

  test("normalises overlapping word timings — real STT emits them, mocks never do", () => {
    const t = buildTimeline({
      canvas: { width: 1920, height: 1080, fps: 30 },
      beats: [beat(0, { audioDurationMs: 1000, words: [
        { word: "one", startMs: 0, endMs: 600 },
        { word: "two", startMs: 400, endMs: 800 },   // starts before "one" ends
        { word: "three", startMs: 700, endMs: 1000 },
      ] })],
      assets: assets(1),
    });
    const cues = t.segments[0]?.captions ?? [];
    for (const [i, cue] of cues.entries()) {
      const prev = cues[i - 1];
      if (prev !== undefined) expect(cue.startMs).toBeGreaterThanOrEqual(prev.endMs);
      expect(cue.endMs).toBeGreaterThan(cue.startMs);
    }
    expect(cues.map((c) => c.text)).toEqual(["one", "two", "three"]);
  });

  test("drops a word left with no room rather than emitting a zero-length cue", () => {
    const t = buildTimeline({
      canvas: { width: 1920, height: 1080, fps: 30 },
      beats: [beat(0, { audioDurationMs: 1000, words: [
        { word: "long", startMs: 0, endMs: 1000 },
        { word: "squeezed", startMs: 990, endMs: 1000 },
      ] })],
      assets: assets(1),
    });
    expect(t.segments[0]?.captions.map((c) => c.text)).toEqual(["long"]);
  });

  test("keeps words in arrival order even if STT reports them out of order", () => {
    const t = buildTimeline({
      canvas: { width: 1920, height: 1080, fps: 30 },
      beats: [beat(0, { audioDurationMs: 1000, words: [
        { word: "second", startMs: 500, endMs: 900 },
        { word: "first", startMs: 0, endMs: 400 },
      ] })],
      assets: assets(1),
    });
    const cues = t.segments[0]?.captions ?? [];
    expect(cues.map((c) => c.text)).toEqual(["first", "second"]);
  });

  test("refuses to compose nothing", () => {
    expect(() => buildTimeline({ canvas: { width: 1920, height: 1080, fps: 30 }, beats: [], assets: {} }))
      .toThrow(/no beats/);
  });
});
