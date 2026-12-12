import { describe, expect, test } from "bun:test";
import { buildTimeline } from "@stages/compose/build.ts";
import { kenBurnsPair } from "@shared/kenburns.ts";

/**
 * The person's own pictures, animated. More pictures than beats puts several on
 * one beat — the picture changes, the voice and the captions do not move. Fewer
 * pictures than beats holds one across beats, and a held picture must not play
 * its last move backwards, which is what the old seed mapping did to seeds 0/1.
 */
const beat = (index: number, more: string[] = []) => ({
  index, text: "t", audioAsset: `nar-${index}`, audioDurationMs: 6000, imageAsset: `img-${index}`,
  ...(more.length === 0 ? {} : { moreImageAssets: more }),
  words: [{ word: "a", startMs: 0, endMs: 500 }, { word: "b", startMs: 5000, endMs: 5500 }],
});
const assets = { "nar-0": "a.wav", "img-0": "a.png", "img-0-1": "b.png", "img-0-2": "c.png", "nar-1": "b.wav", "img-1": "d.png" };
const canvas = { width: 1920, height: 1080, fps: 30 };

describe("a beat carrying several pictures", () => {
  const plain = buildTimeline({ canvas, beats: [beat(0), beat(1)], assets });
  const split = buildTimeline({ canvas, beats: [beat(0, ["img-0-1", "img-0-2"]), beat(1)], assets });
  const shots = split.segments[0]?.shots ?? [];

  test("becomes one shot per picture, filling the beat exactly", () => {
    // img-1 holds a 6 s beat alone, so since compose 1.2.0 it is two moves (every shot over 4 s is).
    expect(shots.map((s) => s.assetId)).toEqual(["img-0", "img-0-1", "img-0-2", "img-1", "img-1"]);
    expect(shots.slice(0, 3).reduce((n, s) => n + s.durationMs, 0)).toBe(6000);
    expect(shots[3]?.startMs).toBe(6000);
  });

  test("keeps the beat's own id on its first shot, so edits still name it", () => {
    expect(shots.map((s) => s.id)).toEqual(["shot-0000", "shot-0000-1", "shot-0000-2", "shot-0001", "shot-0001-m1"]);
  });

  test("moves each picture differently", () => {
    const moves = new Set(shots.slice(0, 3).map((s) => JSON.stringify([s.from, s.to])));
    expect(moves.size).toBe(3);
  });

  test("leaves the narration and the captions exactly where they were", () => {
    expect(split.audio).toEqual(plain.audio);
    expect(split.segments[0]?.captions).toEqual(plain.segments[0]?.captions);
    expect(split.segments[0]?.durationMs).toBe(plain.segments[0]?.durationMs);
  });
});

describe("a picture held across beats", () => {
  const reverse = (m: { from: unknown; to: unknown }) => JSON.stringify([m.to, m.from]);
  const move = (m: { from: unknown; to: unknown }) => JSON.stringify([m.from, m.to]);

  test("seeds 0 and 1 are mirror moves, which is the problem", () => {
    expect(move(kenBurnsPair({ seed: 1, durationMs: 4000 }))).toBe(reverse(kenBurnsPair({ seed: 0, durationMs: 4000 })));
  });

  for (const seed of [0, 1, 2, 3, 4, 5, 6, 7]) {
    test(`held, seed ${seed}: the second beat neither reverses nor repeats the first move`, () => {
      const held = { ...beat(1), held: true };
      // The held beat's first move against the move the picture was last seen making (6 s beats are two moves each).
      const shots = buildTimeline({ canvas, beats: [beat(0), held], assets, seed }).segments[0]?.shots ?? [];
      const a = shots.filter((s) => s.id.startsWith("shot-0000")).at(-1);
      const b = shots.find((s) => s.id === "shot-0001");
      expect(move(b!)).not.toBe(reverse(a!));
      expect(move(b!)).not.toBe(move(a!));
    });
  }
});
