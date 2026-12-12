import { describe, expect, test } from "bun:test";
import { packFor } from "@api/run-director.ts";
import { buildFootage } from "@stages/compose/footage.ts";
import { upgrade } from "@core/timeline-upgrade.ts";

/**
 * Code picks the pack (plan 07 §4.4): clip ops for a film whose base track is video,
 * shot ops for a narrated one. Two closed vocabularies of the size a 7B was measured
 * on, rather than one open one of fourteen verbs — and the model never chooses which.
 */
const footage = buildFootage({
  canvas: { width: 640, height: 360, fps: 30 }, assets: { "clip-0000": "a.mp4" },
  clips: [{ assetId: "clip-0000", durationMs: 2000, hasAudio: true }],
});
const narrated = upgrade({
  version: 1, canvas: { width: 640, height: 360, fps: 30 }, assets: { i: "i.png" },
  segments: [{ id: "s", kind: "body", startMs: 0, durationMs: 1000, captions: [],
    shots: [{ id: "shot-0000", assetId: "i", startMs: 0, durationMs: 1000,
      from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 1, h: 1 } }] }],
  audio: [],
});

describe("which pack edits a film", () => {
  test("a footage film goes to the cutter, whatever the profile names", () => {
    expect(packFor(footage, "editor")).toBe("cutter");
  });

  test("a narrated film keeps the profile's director", () => {
    expect(packFor(narrated, "editor")).toBe("editor");
  });
});
