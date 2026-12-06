import { describe, expect, test } from "bun:test";
import { parseTimeline } from "@core/timeline.ts";

const valid = {
  version: 1,
  canvas: { width: 1920, height: 1080, fps: 30 },
  assets: { "img-1": "images/001.png", "img-2": "images/002.png", "nar-1": "audio/nar.wav" },
  segments: [
    {
      id: "seg-1",
      kind: "body",
      startMs: 0,
      durationMs: 10_000,
      shots: [
        { id: "s1", assetId: "img-1", startMs: 0,    durationMs: 5000,
          from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } },
        { id: "s2", assetId: "img-2", startMs: 5000, durationMs: 5000,
          from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 0.9, h: 0.9 } },
      ],
      captions: [
        { text: "Once", startMs: 0,   endMs: 400 },
        { text: "upon", startMs: 400, endMs: 820 },
      ],
    },
  ],
  audio: [{ id: "a1", assetId: "nar-1", role: "narration", startMs: 0, gainDb: 0 }],
};

type Patch = readonly [path: string, value: unknown];

/**
 * Returns a clone of the fixture with dotted paths overwritten. These tests exist to build
 * shapes the schema must REJECT, which a well-typed literal cannot express — routing every
 * mutation through one `unknown`-based helper keeps the test file free of `any`.
 */
function patched(...patches: readonly Patch[]): unknown {
  const root: unknown = structuredClone(valid);
  for (const [path, value] of patches) {
    const keys = path.split(".");
    const last = keys.pop();
    if (last === undefined) throw new Error(`empty patch path`);
    let node = root as Record<string, unknown>;
    for (const key of keys) {
      const next = node[key];
      if (typeof next !== "object" || next === null) throw new Error(`bad patch path: ${path}`);
      node = next as Record<string, unknown>;
    }
    node[last] = value;
  }
  return root;
}

const rejects = (...patches: readonly Patch[]) => () => parseTimeline(patched(...patches));

describe("parseTimeline", () => {
  test("accepts a well-formed timeline", () => {
    expect(parseTimeline(valid).segments[0]?.shots).toHaveLength(2);
  });

  test("rejects unknown keys — a renderer must not silently ignore a field compose emits", () => {
    expect(rejects(["canvas.bitrate", "8M"])).toThrow();
  });

  test("rejects a shot referencing an asset that is not in the asset map", () => {
    expect(rejects(["segments.0.shots.0.assetId", "img-missing"])).toThrow(/img-missing/);
  });

  test("rejects an audio track referencing an unknown asset", () => {
    expect(rejects(["audio.0.assetId", "nar-missing"])).toThrow(/nar-missing/);
  });

  test("rejects overlapping shots — a still cannot show two images at once", () => {
    expect(rejects(["segments.0.shots.1.startMs", 4999])).toThrow(/overlap/i);
  });

  test("accepts shots that touch exactly at a boundary", () => {
    expect(() => parseTimeline(patched(["segments.0.shots.1.startMs", 5000]))).not.toThrow();
  });

  test("rejects a shot running past the end of its segment", () => {
    expect(rejects(["segments.0.shots.1.durationMs", 6000])).toThrow(/segment/i);
  });

  test("rejects a Ken Burns rect outside the 0..1 source frame", () => {
    expect(rejects(["segments.0.shots.0.to", { x: 0.5, y: 0, w: 0.8, h: 1 }])).toThrow();
  });

  test("rejects a zero-area Ken Burns rect", () => {
    expect(rejects(["segments.0.shots.0.to.w", 0])).toThrow();
  });

  test("rejects a caption cue that ends before it starts", () => {
    expect(rejects(["segments.0.captions.0.endMs", 0])).toThrow();
  });

  test("rejects caption cues that overlap or run out of order", () => {
    expect(rejects(["segments.0.captions.1.startMs", 100])).toThrow(/order/i);
  });

  test("rejects a non-positive fps", () => {
    expect(rejects(["canvas.fps", 0])).toThrow();
  });

  test("rejects odd canvas dimensions — yuv420p encoders need even width and height", () => {
    expect(rejects(["canvas.width", 1921])).toThrow();
  });

  test("rejects an unknown audio role", () => {
    expect(rejects(["audio.0.role", "podcast"])).toThrow();
  });

  test("allows an empty asset map only when nothing references it", () => {
    const t = patched(["assets", {}], ["segments.0.shots", []], ["audio", []]);
    expect(() => parseTimeline(t)).not.toThrow();
  });
});
