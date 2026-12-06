import { describe, expect, test } from "bun:test";
import { Edits, EditOp, foldLog, MOTION } from "@core/edits.ts";

/**
 * The edit vocabulary, borrowed from the verbs an editor already has — retime, trim,
 * cut, level — and constrained to what THIS pipeline's IR can actually express.
 *
 * The constraint that shapes everything: an op is a typed, validated value, never a
 * free-form mutation of the Timeline. An LLM reaches the IR only through this schema
 * and the compose fold, so a confidently wrong model produces a rejected op rather
 * than a corrupt video.
 */
describe("EditOp", () => {
  test("retime states an absolute duration, because relative targets oscillate", () => {
    // HyperFrames' own guidance, and it holds here: "shot 3 = 7s" lands in one pass,
    // "a bit longer" invites a second guess.
    const op = EditOp.parse({ op: "retime", shot: "shot-0002", seconds: 7 });
    expect(op).toEqual({ op: "retime", shot: "shot-0002", seconds: 7 });
  });

  test("retime refuses a duration that is not positive", () => {
    expect(() => EditOp.parse({ op: "retime", shot: "shot-0002", seconds: 0 })).toThrow();
    expect(() => EditOp.parse({ op: "retime", shot: "shot-0002", seconds: -2 })).toThrow();
  });

  test("cut names one shot", () => {
    expect(EditOp.parse({ op: "cut", shot: "shot-0004" }).op).toBe("cut");
  });

  test("caption carries `was`, so a stale edit is dropped rather than applied blind", () => {
    const op = EditOp.parse({
      op: "caption", shot: "shot-0001", ordinal: 2, was: "teh", text: "the",
    });
    expect(op).toMatchObject({ was: "teh", text: "the" });
  });

  test("caption without `was` is refused — there would be no staleness guard", () => {
    expect(() => EditOp.parse({ op: "caption", shot: "shot-0001", ordinal: 2, text: "x" }))
      .toThrow();
  });

  test("motion picks from a fixed table; the model never emits a rect", () => {
    const op = EditOp.parse({ op: "motion", shot: "shot-0000", preset: "zoomIn" });
    expect(MOTION[op.op === "motion" ? op.preset : "still"]).toBeDefined();
  });

  test("motion refuses a preset outside the table", () => {
    expect(() => EditOp.parse({ op: "motion", shot: "shot-0000", preset: "spin" })).toThrow();
  });

  test("level is expressible because AudioTrack already has gainDb", () => {
    expect(EditOp.parse({ op: "level", shot: "shot-0003", gainDb: -3 }).op).toBe("level");
  });

  test("an unknown verb is refused rather than ignored", () => {
    expect(() => EditOp.parse({ op: "restack", shot: "shot-0000", track: 2 })).toThrow();
  });

  test("unknown keys are refused — strict, like the Timeline it edits", () => {
    expect(() => EditOp.parse({ op: "cut", shot: "shot-0000", extra: 1 })).toThrow();
  });
});

describe("MOTION table", () => {
  test("every preset yields two rects the Timeline would accept", () => {
    for (const [name, pair] of Object.entries(MOTION)) {
      expect(pair.from.x + pair.from.w, name).toBeLessThanOrEqual(1);
      expect(pair.to.y + pair.to.h, name).toBeLessThanOrEqual(1);
    }
  });

  test("still does not move, and zoomIn ends tighter than it starts", () => {
    expect(MOTION.still.from).toEqual(MOTION.still.to);
    expect(MOTION.zoomIn.to.w).toBeLessThan(MOTION.zoomIn.from.w);
  });
});

describe("foldLog", () => {
  const retime = (shot: string, seconds: number) => ({ op: "retime" as const, shot, seconds });

  test("an empty log is an empty document, not a document full of defaults", () => {
    expect(foldLog([])).toEqual(Edits.parse({}));
  });

  test("later ops on the same key win", () => {
    const out = foldLog([retime("shot-0001", 4), retime("shot-0001", 9)]);
    expect(out.shots["shot-0001"]?.seconds).toBe(9);
  });

  test("ops on different shots coexist", () => {
    const out = foldLog([retime("shot-0001", 4), retime("shot-0002", 6)]);
    expect(Object.keys(out.shots).sort()).toEqual(["shot-0001", "shot-0002"]);
  });

  test("a cut subsumes earlier timing edits on the same shot", () => {
    // Retiming a shot you then delete is not an instruction worth carrying.
    const out = foldLog([retime("shot-0003", 9), { op: "cut", shot: "shot-0003" }]);
    expect(out.shots["shot-0003"]).toEqual({ cut: true });
  });

  test("two logs reaching the same state fold identically, which is what makes undo free", () => {
    const a = foldLog([retime("shot-0001", 4), retime("shot-0001", 7)]);
    const b = foldLog([retime("shot-0001", 7)]);
    expect(a).toEqual(b);
  });

  test("captions fold per ordinal, not per shot", () => {
    const out = foldLog([
      { op: "caption", shot: "shot-0000", ordinal: 0, was: "a", text: "A" },
      { op: "caption", shot: "shot-0000", ordinal: 3, was: "b", text: "B" },
    ]);
    expect(Object.keys(out.captions["shot-0000"] ?? {})).toEqual(["0", "3"]);
  });

  test("the fold never mutates its input", () => {
    const log = [retime("shot-0001", 4)];
    const copy = structuredClone(log);
    foldLog(log);
    expect(log).toEqual(copy);
  });

  test("the result parses as Edits, so the pipeline can trust it", () => {
    const out = foldLog([retime("shot-0001", 4), { op: "level", shot: "shot-0001", gainDb: -2 }]);
    expect(() => Edits.parse(out)).not.toThrow();
  });
});
