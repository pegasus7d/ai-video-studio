import { describe, expect, test } from "bun:test";
import { TimelineV1 } from "@core/timeline.ts";
import { toComposition } from "@shared/composition.ts";
import { contractProblems } from "@shared/composition/contract.ts";

/**
 * Motion that ffmpeg cannot do, which is the entire reason for a browser.
 *
 * Until now the browser path rendered exactly what the ffmpeg path rendered — a
 * Ken Burns move over a still, with captions. That is an engine with nothing
 * using it.
 *
 * The values are not invented. HyperFrames publishes a transition table measured
 * on its own films (`skills/hyperframes/references/motion.md`) and OpenMotion's
 * `animate` skill publishes the curves; both are in the reference checkouts.
 * Blur swap: out on opacity with ~8px blur in 0.13–0.2s, in with blur → 0 in
 * 0.13s, the ground never cutting. Entrances ease OUT, never in — ease-in delays
 * the exact moment a viewer is watching.
 */
const timeline = TimelineV1.parse({
  version: 1,
  canvas: { width: 1920, height: 1080, fps: 30 },
  assets: { a: "a.png", b: "b.png", c: "c.png" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 9000,
    shots: [
      { id: "shot-0000", assetId: "a", startMs: 0, durationMs: 3000,
        from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0.1, y: 0, w: 0.9, h: 0.9 } },
      { id: "shot-0001", assetId: "b", startMs: 3000, durationMs: 3000,
        from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 1, h: 1 } },
      { id: "shot-0002", assetId: "c", startMs: 6000, durationMs: 3000,
        from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0.2, y: 0.1, w: 0.7, h: 0.7 } },
    ],
    captions: [{ text: "one", startMs: 100, endMs: 600 }],
  }],
  audio: [],
});

const html = toComposition(timeline, { assetBase: "." });
const still = toComposition(timeline, { assetBase: ".", motion: "none" });

describe("transitions between shots", () => {
  test("a seam dissolves rather than cutting", () => {
    expect(html).toContain("blur(");
    expect(html).toMatch(/#shot-0001 \.pic[\s\S]*?filter/u);
  });

  test("the incoming shot starts BEFORE the outgoing one ends, or there is no overlap", () => {
    // A crossfade with no overlap is a cut with extra steps.
    const starts = [...html.matchAll(/timeline\.fromTo\("#shot-0001 \.pic"[\s\S]{0,400}?,\s*([\d.]+)\)/gu)]
      .map((m) => Number(m[1]));
    expect(Math.min(...starts)).toBeLessThan(3);
  });

  test("the first shot has nothing to come from, so it does not fade in from nowhere", () => {
    const first = /timeline\.fromTo\("#shot-0000 \.pic",\s*\{\s*opacity: 0/u.test(html);
    expect(first).toBe(false);
  });

  test("the last shot still ends, so the video does not freeze on it", () => {
    expect(html).toContain('timeline.set("#shot-0002 .pic", { opacity: 0, visibility: "hidden" }, 9)');
  });
});

describe("the Ken Burns move itself", () => {
  test("is eased, because a linear push reads as a machine panning", () => {
    expect(html).toContain('ease: "inOutCubic"');
  });

  test("a shot that does not move gets no easing it cannot use", () => {
    expect(html).toContain('timeline.set("#shot-0001 .pic"');
  });
});

describe("captions", () => {
  test("rise into place rather than appearing", () => {
    expect(html).toMatch(/#cue-0 span[\s\S]{0,200}?y:/u);
  });

  test("ease out, never in — ease-in delays the moment someone is watching", () => {
    expect(html).toMatch(/#cue-0 span[\s\S]{0,300}?ease: "outQuart"/u);
  });
});

describe("motion: none", () => {
  test("gives exactly the old composition, so the ffmpeg-equivalent path survives", () => {
    expect(still).not.toMatch(/filter: "blur\(/u);
    expect(still).not.toContain("inOutCubic");
  });

  test("and still obeys the contract", () => {
    expect(contractProblems(still)).toEqual([]);
  });
});

describe("whatever the motion", () => {
  test("the contract still holds, because determinism is not negotiable", () => {
    expect(contractProblems(html)).toEqual([]);
  });

  test("every shot is still accounted for", () => {
    for (const id of ["shot-0000", "shot-0001", "shot-0002"]) expect(html).toContain(id);
  });
});
