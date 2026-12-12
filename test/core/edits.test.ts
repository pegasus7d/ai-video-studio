import { describe, expect, test } from "bun:test";
import { Edits, EditOp, foldLog, MOTION, NarratedOp } from "@core/edits.ts";
import { loadBlocks } from "@core/block.ts";
import { checkOp } from "@shared/edit-check.ts";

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

/**
 * Blocks as ops (plan 07 S5, ADR 0022). A model names a block and fills its typed
 * values; it never writes HTML. `overlay` is placed in film time, `title` rides a
 * shot so a later retime or cut carries it along.
 */
describe("overlay and title", () => {
  const retime = (shot: string, seconds: number) => ({ op: "retime" as const, shot, seconds });
  const facts = [
    { id: "shot-0000", startMs: 0, durationMs: 4000, cues: ["a"] },
    { id: "shot-0001", startMs: 4000, durationMs: 6000, cues: ["b"] },
  ];
  const overlay = (over: Record<string, unknown> = {}) =>
    NarratedOp.parse({ op: "overlay", block: "stat-counter", at: 2, seconds: 4, params: { value: 8848 }, ...over });

  test("overlay with a param out of range is refused with `param-out-of-range`", () => {
    const refusal = checkOp(overlay({ params: { value: -5 } }), facts);
    expect(refusal?.code).toBe("param-out-of-range");
    expect(refusal?.message).toContain("value");
  });

  test("a valid overlay passes", () => expect(checkOp(overlay(), facts)).toBeUndefined());

  test("a param the block does not declare is refused, naming the ones it does", () => {
    const refusal = checkOp(overlay({ params: { colour: "#ffffff" } }), facts);
    expect(refusal?.code).toBe("unknown-param");
    expect(refusal?.message).toContain("accent");
  });

  test("a block that does not exist is refused", () => {
    expect(checkOp(overlay({ block: "fireworks" }), facts)?.code).toBe("no-such-block");
  });

  test("a length the block cannot run for is refused", () => {
    expect(checkOp(overlay({ seconds: 1 }), facts)?.code).toBe("duration-out-of-range");
  });

  test("an overlay running past the end of the film is refused", () => {
    expect(checkOp(overlay({ at: 8 }), facts)?.code).toBe("past-the-end");
  });

  test("a block not drawn for this canvas is refused", () => {
    const wide = new Map([...loadBlocks()].map(([id, b]) => [id, { ...b, manifest: { ...b.manifest, canvas: ["16:9" as const] } }]));
    const refusal = checkOp(overlay(), facts, { canvas: { width: 1080, height: 1920 }, blocks: wide });
    expect(refusal?.code).toBe("does-not-fit-canvas");
  });

  test("title rides a shot, and its text is checked against the block it is drawn as", () => {
    const title = (shot: string, text: string) => NarratedOp.parse({ op: "title", shot, text, as: "lower-third" });
    expect(checkOp(title("shot-0001", "Base camp"), facts)).toBeUndefined();
    expect(checkOp(title("shot-0009", "Base camp"), facts)?.code).toBe("no-such-shot");
    expect(checkOp(title("shot-0001", "x".repeat(41)), facts)?.code).toBe("param-out-of-range");
  });

  test("overlays fold in order; a title folds per shot and goes with a cut", () => {
    const out = foldLog([
      overlay(), overlay({ at: 6 }),
      { op: "title", shot: "shot-0001", text: "One", as: "title-card" },
      { op: "title", shot: "shot-0001", text: "Two", as: "title-card" },
      { op: "title", shot: "shot-0000", text: "Gone", as: "title-card" },
      { op: "cut", shot: "shot-0000" },
    ]);
    expect(out.overlays?.map((o) => o.at)).toEqual([2, 6]);
    expect(out.titles).toEqual({ "shot-0001": { text: "Two", as: "title-card" } });
  });

  test("a log with no block ops folds to exactly what it did before", () => {
    // Edits is hashed into compose's input: a new empty key would move every artifactId.
    expect(Object.keys(foldLog([retime("shot-0001", 7)]))).toEqual(["shots", "captions"]);
  });
});
