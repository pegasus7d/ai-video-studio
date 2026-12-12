import { describe, expect, test } from "bun:test";
import { FilmRule } from "@shared/film-check/rules.ts";
import { fixFor, MECHANICAL, NO_MECHANICAL_FIX } from "@shared/film-check/fixes.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import { TimelineV1 } from "@core/timeline.ts";
import { foldLog } from "@core/edits.ts";

/**
 * The findings a machine can fix without asking anyone.
 *
 * Most of what the check reports has one obvious correction, and sending those to a
 * model is paying ten seconds and an 80% hit rate for arithmetic. The model is for
 * judgement — which of six faults matters — not for "the last line holds 480 ms and
 * the floor is 2000".
 *
 * Every rule is either in the table or in `NO_MECHANICAL_FIX` with a reason. A rule
 * that is in neither is a rule nobody decided about, and this test makes that a
 * failing build rather than a silent omission.
 */
const canvas = { width: 1920, height: 1080 };
const shots = [
  { id: "shot-0000", durationMs: 6000 },
  { id: "shot-0001", durationMs: 5000 },
  { id: "shot-0002", durationMs: 4000 },
];

describe("every rule has been decided about", () => {
  for (const rule of FilmRule.options) {
    test(`${rule}: fixable, or listed as not`, () => {
      const decided =
        (MECHANICAL as ReadonlyArray<string>).includes(rule) ||
        Object.hasOwn(NO_MECHANICAL_FIX, rule);
      expect(`${rule}: ${decided ? "decided" : "UNDECIDED"}`).toBe(`${rule}: decided`);
    });
  }
});

describe("the declared set and the code agree", () => {
  test("every mechanical rule actually returns an op when given a real finding", () => {
    const sample: Record<string, Parameters<typeof fixFor>[0]> = {
      last_line_short: { rule: "last_line_short", level: "P1", atMs: 0,
        measured: { shownMs: 480 }, floor: { lastLineMs: 2000 }, message: "" },
      move_imperceptible: { rule: "move_imperceptible", level: "P1", atMs: 0,
        shot: "shot-0000", measured: { pxPerSecond: 11 }, floor: { minPxPerSecond: 20 }, message: "" },
      move_lurch: { rule: "move_lurch", level: "P1", atMs: 0,
        shot: "shot-0001", measured: { pxPerSecond: 400 }, floor: { maxPxPerSecond: 120 }, message: "" },
    };
    for (const rule of MECHANICAL) {
      expect(`${rule}: ${fixFor(sample[rule]!, shots, canvas) === undefined ? "none" : "op"}`)
        .toBe(`${rule}: op`);
    }
  });

  test("nothing is in both lists, or the reason would contradict the fix", () => {
    for (const rule of MECHANICAL) {
      expect(`${rule}: ${Object.hasOwn(NO_MECHANICAL_FIX, rule)}`).toBe(`${rule}: false`);
    }
  });
});

describe("the fixes that are arithmetic", () => {
  test("a last line too short lengthens the last shot to the floor", () => {
    const op = fixFor({
      rule: "last_line_short", level: "P1", atMs: 9000,
      measured: { shownMs: 480 }, floor: { lastLineMs: 2000 }, message: "",
    }, shots, canvas);
    expect(op?.op).toBe("retime");
    expect(op?.shot).toBe("shot-0002");
    // The shortfall added to what it had, not a number from nowhere.
    expect((op as { seconds: number }).seconds).toBeCloseTo(4 + 1.52, 2);
  });

  test("an imperceptible move becomes a move you can see, on that shot", () => {
    const op = fixFor({
      rule: "move_imperceptible", level: "P1", atMs: 0, shot: "shot-0000",
      measured: { pxPerSecond: 11 }, floor: { minPxPerSecond: 20 }, message: "",
    }, shots, canvas);
    expect(op?.op).toBe("motion");
    expect(op?.shot).toBe("shot-0000");
  });

  test("a lurching move is calmed rather than removed", () => {
    const op = fixFor({
      rule: "move_lurch", level: "P1", atMs: 0, shot: "shot-0001",
      measured: { pxPerSecond: 400 }, floor: { maxPxPerSecond: 120 }, message: "",
    }, shots, canvas);
    expect(op?.op).toBe("motion");
    expect((op as { preset: string }).preset).toBe("still");
  });
});

/** One shot with a 12% push, which is imperceptible on anything past about six seconds. */
const oneShot = (durationMs: number, width: number, height: number, move?: { from: unknown; to: unknown }) =>
  TimelineV1.parse({
    version: 1, canvas: { width, height, fps: 30 }, assets: { a: "a.png" },
    segments: [{
      id: "body", kind: "body", startMs: 0, durationMs,
      shots: [{ id: "shot-0000", assetId: "a", startMs: 0, durationMs,
        ...(move ?? { from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 0.88, h: 0.88 } }) }],
      captions: [],
    }],
    audio: [{ id: "n0", assetId: "a", role: "narration", startMs: 0, gainDb: 0 }],
  });
const imperceptible = (t: TimelineV1) => checkTimeline(t).find((f) => f.rule === "move_imperceptible");

describe("the suggested move actually clears move_imperceptible", () => {
  // zoomIn's travel is fixed, so it stopped clearing the finding at about seven
  // seconds — the fix the check named did not fix the check.
  for (const [width, height] of [[1920, 1080], [1080, 1920], [1280, 720]] as const) {
    for (const seconds of [12, 14, 20, 30]) {
      test(`${seconds}s at ${width}x${height}`, () => {
        const before = oneShot(seconds * 1000, width, height);
        const finding = imperceptible(before);
        expect(finding).toBeDefined();
        const op = fixFor(finding!, [{ id: "shot-0000", durationMs: seconds * 1000 }], before.canvas);
        expect(op).toBeDefined();
        const e = foldLog([op!]).shots["shot-0000"]!;
        const after = oneShot(seconds * 1000, width, height, { from: e.from, to: e.to });
        expect(imperceptible(after)?.message ?? "cleared").toBe("cleared");
        expect(checkTimeline(after).some((f) => f.rule === "move_lurch")).toBe(false);
      });
    }
  }

  test("past what any crop can carry, it offers nothing rather than a fix that is not one", () => {
    const t = oneShot(60_000, 1280, 720);
    expect(fixFor(imperceptible(t)!, [{ id: "shot-0000", durationMs: 60_000 }], t.canvas)).toBeUndefined();
  });
});

describe("the ones a machine must NOT guess at", () => {
  test("an overlong shot has no mechanical fix, and the reason says why", () => {
    expect(NO_MECHANICAL_FIX["shot_overlong"]).toContain("narration");
  });

  test("a silent film is not an edit op at all", () => {
    expect(NO_MECHANICAL_FIX["film_silent"]).toBeDefined();
  });

  test("a finding naming a shot that no longer exists yields nothing", () => {
    expect(fixFor({
      rule: "move_imperceptible", level: "P1", atMs: 0, shot: "shot-0099",
      measured: {}, floor: {}, message: "",
    }, shots, canvas)).toBeUndefined();
  });
});
