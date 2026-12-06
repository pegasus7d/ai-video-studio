import { describe, expect, test } from "bun:test";
import { kenBurnsPair } from "@shared/kenburns.ts";

/**
 * A long shot needs a bigger move, or it is a photograph.
 *
 * HyperFrames measures its own films at shots averaging 1.8–3 seconds "with
 * motion inside them". Ours run twelve to fifteen seconds, because narration
 * decides their length, and a 12% push spread over fifteen seconds moves about
 * eight pixels a second at 1080p. That is below the threshold at which anyone
 * perceives motion at all — which is why three deep-sea images over
 * forty-five seconds looked like a slideshow however good the transition was.
 *
 * The fix is not one global number: a two-second shot with a 30% push is a
 * lurch. The move scales with the time it has.
 */
const span = (p: { from: { w: number }; to: { w: number } }): number =>
  Math.abs(p.from.w - p.to.w);

describe("the push scales with the shot", () => {
  test("a long shot moves further than a short one", () => {
    const short = kenBurnsPair({ seed: 0, durationMs: 2000 });
    const long = kenBurnsPair({ seed: 0, durationMs: 15000 });
    expect(span(long)).toBeGreaterThan(span(short) * 1.5);
  });

  test("a short shot is not lurched around", () => {
    expect(span(kenBurnsPair({ seed: 0, durationMs: 1500 }))).toBeLessThan(0.12);
  });

  test("a very long shot still stops somewhere sane", () => {
    // Past about a third the image is soft and the crop starts cutting heads.
    expect(span(kenBurnsPair({ seed: 0, durationMs: 60_000 }))).toBeLessThanOrEqual(0.34);
  });

  test("an explicit zoom still wins, because a profile asked for it", () => {
    expect(span(kenBurnsPair({ seed: 0, durationMs: 15000, zoom: 0.1 }))).toBeCloseTo(0.1, 5);
  });

  test("no duration behaves exactly as before, so nothing already working changes", () => {
    expect(kenBurnsPair({ seed: 3 })).toEqual(kenBurnsPair({ seed: 3, durationMs: 0 }));
  });
});

describe("the move is still deterministic", () => {
  test("same seed and duration, same move", () => {
    expect(kenBurnsPair({ seed: 7, durationMs: 9000 }))
      .toEqual(kenBurnsPair({ seed: 7, durationMs: 9000 }));
  });

  test("consecutive shots do not all drift the same way", () => {
    const moves = [0, 1, 2, 3].map((seed) => kenBurnsPair({ seed, durationMs: 8000 }));
    const inward = moves.filter((m) => m.from.w > m.to.w).length;
    expect(inward).toBeGreaterThan(0);
    expect(inward).toBeLessThan(4);
  });
});
