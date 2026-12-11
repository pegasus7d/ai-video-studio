import { describe, expect, test } from "bun:test";
import { TimelineV1, type TimelineV1 as Timeline } from "@core/timeline.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";

/**
 * The first thing in this project that measures its own output.
 *
 * Until now nothing did — not a frame, not a timing, not a line of text — so
 * the only detector of "this does not look good" was the person watching it,
 * and every diagnosis I made between their messages was a guess. Three rounds
 * of one experiment scored 30%, 15% and 85% with only the instruction
 * changing: the model was never the variable, the harness was, and a harness
 * with no measurement in it cannot improve anything on purpose.
 *
 * Every threshold is HyperFrames' own where they publish one, and marked ours
 * where it is not. The numbers live in one object so the spec and the check
 * cannot disagree.
 */
const shot = (over: Record<string, unknown> = {}) => ({
  id: "shot-0000", assetId: "a", startMs: 0, durationMs: 4000,
  from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 0.88, h: 0.88 },
  ...over,
});

const film = (over: Record<string, unknown> = {}): Timeline => TimelineV1.parse({
  version: 1,
  canvas: { width: 1920, height: 1080, fps: 30 },
  assets: { a: "a.png" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 4000,
    shots: [shot()],
    captions: [{ text: "one", startMs: 200, endMs: 1400 }],
    ...over,
  }],
  audio: [{ id: "n0", assetId: "a", role: "narration", startMs: 0, gainDb: 0 }],
});

const rules = (t: Timeline): string[] => checkTimeline(t).map((f) => f.rule);

describe("a shot held too long", () => {
  test("over nine seconds is a fault", () => {
    // film.md: a scene is about 19 words, which is nine seconds of narration.
    const t = film({
      durationMs: 14_200,
      shots: [shot({ durationMs: 14_200 })],
      captions: [{ text: "one", startMs: 200, endMs: 14_000 }],
    });
    expect(rules(t)).toContain("shot_overlong");
  });

  test("and the finding carries the number and what it was judged against", () => {
    const t = film({ durationMs: 14_200, shots: [shot({ durationMs: 14_200 })] });
    const f = checkTimeline(t).find((x) => x.rule === "shot_overlong");
    expect(f?.measured["durationMs"]).toBe(14_200);
    expect(f?.floor["maxShotMs"]).toBe(9000);
  });

  test("nine seconds exactly is fine, because a floor is a floor", () => {
    expect(rules(film({ durationMs: 9000, shots: [shot({ durationMs: 9000 })] })))
      .not.toContain("shot_overlong");
  });
});

describe("a move nobody can see", () => {
  test("eight pixels a second is invisible and says so", () => {
    // Measured: a 12% push across fifteen seconds. The user watched exactly
    // this and called it a slideshow.
    const t = film({
      durationMs: 15_000,
      shots: [shot({ durationMs: 15_000, to: { x: 0, y: 0, w: 0.88, h: 0.88 } })],
    });
    const f = checkTimeline(t).find((x) => x.rule === "move_imperceptible");
    expect(f).toBeDefined();
    expect(f?.measured["pxPerSecond"]).toBeLessThan(20);
  });

  test("a shot that does not move at all is a dead stretch, not a slow move", () => {
    const still = { x: 0, y: 0, w: 1, h: 1 };
    const t = film({ durationMs: 5000, shots: [shot({ durationMs: 5000, from: still, to: still })] });
    expect(rules(t)).toContain("dead_stretch");
    expect(rules(t)).not.toContain("move_imperceptible");
  });

  test("a push too fast for its shot is a lurch", () => {
    const t = film({
      durationMs: 1500,
      shots: [shot({ durationMs: 1500, to: { x: 0.3, y: 0.3, w: 0.6, h: 0.6 } })],
      captions: [{ text: "one", startMs: 200, endMs: 1400 }],
    });
    expect(rules(t)).toContain("move_lurch");
  });

  test("a normal shot at the pace the code generates passes", () => {
    // paceFor(5000) is 11%, which is ~23 px/s at 1080 — between the floors.
    const t = film({
      durationMs: 5000,
      shots: [shot({ durationMs: 5000, to: { x: 0, y: 0, w: 0.89, h: 0.89 } })],
      captions: [{ text: "one two three", startMs: 200, endMs: 4800 }],
    });
    expect(rules(t)).not.toContain("move_imperceptible");
    expect(rules(t)).not.toContain("move_lurch");
  });
});

describe("captions", () => {
  test("a line too brief to read is a flash", () => {
    // craftAudit's floor: 0.75 × (500 + 300 × words). The last line is exempt —
    // its fix is `last_line_short` — so the fixture needs a line after it, and
    // a full stop so the grouper does not simply join the two.
    const t = film({
      captions: [
        { text: "one two three four.", startMs: 200, endMs: 700 },
        { text: "five six seven eight", startMs: 900, endMs: 3400 },
      ],
    });
    expect(rules(t)).toContain("caption_flash");
  });

  test("a caption at zero looks like it was always there", () => {
    const t = film({ captions: [{ text: "one", startMs: 0, endMs: 1400 }] });
    expect(rules(t)).toContain("caption_at_zero");
  });

  test("the last line needs two seconds, because it is the one people finish on", () => {
    const t = film({
      durationMs: 6000,
      shots: [shot({ durationMs: 6000 })],
      captions: [{ text: "one two", startMs: 200, endMs: 1000 },
                 { text: "last line here", startMs: 4000, endMs: 4900 }],
    });
    expect(rules(t)).toContain("last_line_short");
  });
});

describe("the shape of the film", () => {
  test("a gap between shots is a blank frame", () => {
    const t = film({
      durationMs: 9000,
      shots: [shot({ durationMs: 4000 }), shot({ id: "shot-0001", startMs: 5000, durationMs: 4000 })],
    });
    expect(rules(t)).toContain("blank_span");
  });

  test("abutting shots are not", () => {
    const t = film({
      durationMs: 8000,
      shots: [shot({ durationMs: 4000 }), shot({ id: "shot-0001", startMs: 4000, durationMs: 4000 })],
      captions: [{ text: "one two", startMs: 200, endMs: 7500 }],
    });
    expect(rules(t)).not.toContain("blank_span");
  });

  test("a film that starts on nothing is a P0, because that frame is the thumbnail", () => {
    // The segment has to be long enough to hold the shot: the IR rejects one
    // that runs past its end, which is a guard this check does not need.
    const t = film({ durationMs: 4500, shots: [shot({ startMs: 500 })] });
    const f = checkTimeline(t).find((x) => x.rule === "first_frame_empty");
    expect(f?.level).toBe("P0");
  });

  test("a silent film is a fault — a viewer notices it before any frame", () => {
    const t = TimelineV1.parse({ ...JSON.parse(JSON.stringify(film())), audio: [] });
    expect(rules(t)).toContain("film_silent");
  });
});

describe("the report", () => {
  test("is ordered worst first, so the first line is the one to fix", () => {
    const t = film({
      durationMs: 14_700,
      shots: [shot({ startMs: 500, durationMs: 14_200 })],
      captions: [{ text: "one", startMs: 0, endMs: 200 }],
    });
    const levels = checkTimeline(t).map((f) => f.level);
    expect(levels[0]).toBe("P0");
    expect([...levels].sort()).toEqual(levels);
  });

  test("every finding says where it is and what to change", () => {
    const t = film({ durationMs: 14_200, shots: [shot({ durationMs: 14_200 })] });
    for (const f of checkTimeline(t)) {
      expect(f.message).toMatch(/^t=\d+\.\d+s/u);
      expect(f.message).toContain("→");
    }
  });

  test("a film with nothing wrong reports nothing", () => {
    const t = film({
      durationMs: 5000,
      shots: [shot({ durationMs: 5000, to: { x: 0, y: 0, w: 0.89, h: 0.89 } })],
      captions: [{ text: "one two three", startMs: 300, endMs: 2500 },
                 { text: "four five six", startMs: 2600, endMs: 4900 }],
    });
    expect(checkTimeline(t)).toEqual([]);
  });
});
