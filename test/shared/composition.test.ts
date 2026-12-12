import { describe, expect, test } from "bun:test";
import { toComposition } from "@shared/composition.ts";
import { unsupported } from "@shared/composition/unsupported.ts";
import { contractProblems } from "@shared/composition/contract.ts";
import { TimelineV1 } from "@core/timeline.ts";

/**
 * Translating our Timeline IR into a HyperFrames composition.
 *
 * This is the seam test ADR 0005 claims already happened and did not: `01-architecture`
 * says moving from Remotion to HyperFrames "cost one provider file plus the
 * compositions", but `src/providers/render/` holds only ffmpeg and mock and
 * `compositions/` is empty. A second real renderer either proves the seam or breaks it.
 *
 * `unsupported()` is the more valuable half: what our IR CANNOT say, listed by the
 * thing that wanted to say it. That list is the specification for the IR's next
 * version, derived rather than guessed.
 */
const timeline = TimelineV1.parse({
  version: 1,
  canvas: { width: 1920, height: 1080, fps: 30 },
  assets: { "img-0000": "a.png", "img-0001": "b.png", "nar-0000": "a.wav" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 5000,
    shots: [
      { id: "shot-0000", assetId: "img-0000", startMs: 0, durationMs: 2000,
        from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } },
      { id: "shot-0001", assetId: "img-0001", startMs: 2000, durationMs: 3000,
        from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 1, h: 1 } },
    ],
    captions: [
      { text: "hello", startMs: 0, endMs: 900 },
      { text: "there", startMs: 900, endMs: 1800 },
    ],
  }],
  audio: [{ id: "nar-0000", assetId: "nar-0000", role: "narration", startMs: 0, gainDb: 0 }],
});

describe("the composition it emits", () => {
  const html = toComposition(timeline, { assetBase: "/assets" });

  test("declares the canvas on the root, in HyperFrames' own attributes", () => {
    expect(html).toContain('data-composition-id="main"');
    expect(html).toContain('data-width="1920"');
    expect(html).toContain('data-height="1080"');
  });

  test("durations are SECONDS, not milliseconds — their schema's unit, not ours", () => {
    // A unit mismatch here is a video that is a thousand times too long, and it
    // would not fail anywhere: it would just render wrong.
    expect(html).toContain('data-duration="5"');
    expect(html).toContain('data-start="2"');
  });

  test("one clip per shot, carrying its asset", () => {
    expect(html).toContain('id="shot-0000"');
    expect(html).toContain('id="shot-0001"');
    expect(html).toContain("/assets/a.png");
  });

  test("registers the page's paused timeline under the composition id", () => {
    expect(html).toContain("window.__timelines");
    expect(html).toContain("window.__timeline()");
  });

  test("Ken Burns becomes a tween, so motion survives the translation", () => {
    expect(html).toContain("timeline.fromTo");
    expect(html).toMatch(/scale|transform/u);
  });

  test("a still shot gets no pointless MOVE", () => {
    // shot-0001's from and to are identical, so its transform is set once and
    // never tweened. It may still have an arrival tween — a shot that does not
    // move can still dissolve in, and that is a transition, not a move.
    expect(html).toContain('timeline.set("#shot-0001 .kb", { transform:');
    expect(html).not.toMatch(/fromTo\("#shot-0001 \.kb",\s*\{\s*transform/u);
  });

  test("captions are escaped, because narration is model output", () => {
    const risky = TimelineV1.parse({
      ...JSON.parse(JSON.stringify(timeline)),
      segments: [{
        ...JSON.parse(JSON.stringify(timeline.segments[0])),
        captions: [{ text: "<script>x</script>", startMs: 0, endMs: 500 }],
      }],
    });
    expect(toComposition(risky, { assetBase: "/a" })).not.toContain("<script>x");
  });
});

describe("what the IR cannot express", () => {
  test("names the gaps rather than silently dropping them", () => {
    const gaps = unsupported(timeline);
    expect(gaps.length).toBeGreaterThan(0);
  });

  test("layers: a shot holds ONE asset, so nothing can sit over anything", () => {
    expect(unsupported(timeline).join(" ")).toContain("layer");
  });

  test("transitions: shots abut, and the IR has no word for what happens between", () => {
    expect(unsupported(timeline).join(" ")).toContain("transition");
  });

  test("captions are a flat list with absolute times, not elements that can animate", () => {
    expect(unsupported(timeline).join(" ")).toContain("caption");
  });

  test("every gap names what would have to change, not just what is missing", () => {
    // A gap list is only useful if it is a specification.
    for (const g of unsupported(timeline)) expect(g.length).toBeGreaterThan(40);
  });
});

describe("the composition obeys the contract it claims to", () => {
  /**
   * These assertions are new because the HTML was never rendered by anything, so
   * nothing had ever disagreed with it. Every one of them failed the first time.
   */
  const timeline = TimelineV1.parse({
    version: 1,
    canvas: { width: 1920, height: 1080, fps: 30 },
    assets: { "img-0": "images/a.png", "img-1": "images/b.png", "aud-0": "audio/a.wav" },
    segments: [{
      id: "body", kind: "body", startMs: 0, durationMs: 8000,
      shots: [
        { id: "shot-0000", assetId: "img-0", startMs: 0, durationMs: 4000,
          from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } },
        { id: "shot-0001", assetId: "img-1", startMs: 4000, durationMs: 4000,
          from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 1, h: 1 } },
      ],
      captions: [
        { text: "one", startMs: 0, endMs: 500 },
        { text: "two", startMs: 500, endMs: 1000 },
      ],
    }],
    audio: [{ id: "nar-0", assetId: "aud-0", role: "narration", startMs: 0, gainDb: 0 }],
  });

  const html = toComposition(timeline, { assetBase: "." });

  test("passes its own contract lint", () => {
    expect(contractProblems(html)).toEqual([]);
  });

  test("captions are timed clips, grouped into lines", () => {
    // They were class="cue", which the contract does not time: all 192 cues of a
    // real video would have been on screen together, over every shot. And then
    // they were one word per clip, which put a single word alone in the middle
    // of a 1080p frame. Two shots plus one line of two words is three clips.
    const timed = [...html.matchAll(/data-start=/gu)].length;
    expect(timed).toBe(3);
    expect(html).toContain('id="cue-0-w0"');
    expect(html).toContain('id="cue-0-w1"');
  });

  test("the root's duration is the segment's, which is what the renderer seeks to", () => {
    expect(html).toContain('data-duration="8"');
  });

  test("a moving shot gets a tween and a still one does not", () => {
    expect(html).toContain("#shot-0000 .pic");
    expect(html).not.toContain("#shot-0001 .kb\",\n        { transform");
  });

  test("no element the timeline transforms carries a CSS transform of its own", () => {
    // Rule 6. An inline transform and a tween on one element fight, and which wins
    // depends on load order.
    const inlineTransforms = [...html.matchAll(/style="[^"]*transform:/gu)].length;
    expect(inlineTransforms).toBe(0);
  });

  test("the runtime is vendored, not fetched", () => {
    // Asserting the page contains no "http" at all was too blunt: the grain is
    // an inline SVG and every SVG carries the xmlns URI
    // `http://www.w3.org/2000/svg`, which fetches nothing. What matters is that
    // nothing is LOADED over the network, which is what the contract checks.
    expect(html).toContain("vendor/anime.umd.min.js");
    expect(html).not.toMatch(/\ssrc=["']https?:/u);
    expect(html).not.toMatch(/@import|<link[^>]+href=["']https?:/u);
    expect(contractProblems(html)).toEqual([]);
  });
});
