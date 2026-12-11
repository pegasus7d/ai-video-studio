import { describe, expect, test } from "bun:test";
import { TimelineV1 } from "@core/timeline.ts";
import { toComposition } from "@shared/composition.ts";
import { contractProblems } from "@shared/composition/contract.ts";

/**
 * The look: grain and a vignette over everything.
 *
 * Reading HyperFrames' own `warm-grain` example, the thing separating their
 * films from ours is not only motion. Their composition is LAYERS, and one of
 * them is a grain texture at 15% over the whole frame, with the footage inset,
 * rounded and shadowed rather than full-bleed. A generated still at 1280px
 * upscaled to 1920 is clean, flat and slightly plastic; grain and a vignette
 * are what make it read as film rather than as a render.
 *
 * It costs nothing — no model, no IR change, one element and a shader-ish
 * gradient — which is why it comes before the layers work that does need IR v2.
 *
 * THE CATCH, and the reason this file exists: their grain is
 * `animation: grain-noise 0.5s steps(1) infinite`. A CSS animation is driven by
 * wall-clock time, and we render by SEEKING a paused timeline — so it would
 * either freeze on one frame or, worse, depend on how long the screenshot took.
 * Ours is stepped from the timeline, which keeps a frame a pure function of its
 * own time.
 */
const timeline = TimelineV1.parse({
  version: 1,
  canvas: { width: 1920, height: 1080, fps: 30 },
  assets: { a: "a.png" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 2000,
    shots: [{
      id: "shot-0000", assetId: "a", startMs: 0, durationMs: 2000,
      from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0.1, y: 0, w: 0.9, h: 0.9 },
    }],
    captions: [{ text: "one", startMs: 0, endMs: 500 }],
  }],
  audio: [],
});

const html = toComposition(timeline, { assetBase: "." });
const plain = toComposition(timeline, { assetBase: ".", motion: "none" });

describe("the look layer", () => {
  test("there is grain over the picture", () => {
    expect(html).toContain("data-look");
    expect(html).toContain("feTurbulence");
  });

  test("and a vignette, which is what stops a flat render looking flat", () => {
    expect(html).toMatch(/radial-gradient/u);
  });

  test("it sits above the shots and below nothing else that matters", () => {
    expect(html.indexOf("data-look")).toBeGreaterThan(html.indexOf("shot-0000"));
  });

  test("grain is stepped FROM THE TIMELINE, never by a CSS animation", () => {
    // Their example uses `animation: ... infinite`, which is wall-clock driven.
    // Seeking a paused timeline would freeze it, or make a frame depend on how
    // long the screenshot took.
    expect(html).not.toMatch(/animation:\s*[\w-]+\s+[\d.]+m?s/u);
    expect(html).toMatch(/#look-grain/u);
  });

  test("it is not a clip, because it is never not there", () => {
    const look = html.slice(html.indexOf("data-look"), html.indexOf("data-look") + 200);
    expect(look).not.toContain("data-start");
  });
});

describe("whatever the look", () => {
  test("the contract still holds", () => {
    expect(contractProblems(html)).toEqual([]);
    expect(contractProblems(plain)).toEqual([]);
  });

  test("motion: none has no look either — it is the ffmpeg-equivalent path", () => {
    expect(plain).not.toContain("data-look");
  });
});
