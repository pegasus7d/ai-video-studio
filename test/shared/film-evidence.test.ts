import { describe, expect, test } from "bun:test";
import { TimelineV1 } from "@core/timeline.ts";
import { checkTimeline, TIMELINE_RULES } from "@shared/film-check/timeline.ts";
import { evidenceOf } from "@shared/film-check/rules.ts";

/**
 * Three states, not two. "Nothing fired" and "nothing was looked at" are different
 * claims, and a loop that reads them as one declares a film it never saw finished.
 */
const film = TimelineV1.parse({
  version: 1,
  canvas: { width: 1920, height: 1080, fps: 30 },
  assets: { a: "a.png" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 14_200,
    shots: [{ id: "shot-0000", assetId: "a", startMs: 0, durationMs: 14_200,
      from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 0.88, h: 0.88 } }],
    captions: [{ text: "one", startMs: 200, endMs: 1400 }],
  }],
  audio: [{ id: "n0", assetId: "a", role: "narration", startMs: 0, gainDb: 0 }],
});

describe("three-state evidence", () => {
  test("ran clean is passed, fired is failed, what the Timeline cannot see is not_run", () => {
    const e = evidenceOf(TIMELINE_RULES, checkTimeline(film));
    expect(e.shot_overlong).toBe("failed");
    expect(e.blank_span).toBe("passed");
    // Type size lives in the composition, not the Timeline: never "passed" from here.
    expect(e.text_below_floor).toBe("not_run");
    expect(e.nothing_new).toBe("not_run");
  });
});
