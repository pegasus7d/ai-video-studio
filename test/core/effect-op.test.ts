import { describe, expect, test } from "bun:test";
import { EditOp, foldLog } from "@core/edits.ts";
import { checkOp } from "@shared/edit-check.ts";

/**
 * `effect` (plan 07 §4.7, S13, ADR 0025): a reactive block on one clip of a footage
 * film, refused when something it follows has no resolved track. Clips are the shots
 * of a footage film, `clip-0000` onwards.
 */
describe("effect", () => {
  const clips = [
    { id: "clip-0000", startMs: 0, durationMs: 6000, cues: [] },
    { id: "clip-0001", startMs: 6000, durationMs: 5000, cues: [] },
  ];
  const analysed = new Map([["clip-0000", new Set(["landmarks", "matte"] as const)], ["clip-0001", new Set(["matte"] as const)]]);
  const effect = (over: Record<string, unknown> = {}) =>
    EditOp.parse({ op: "effect", block: "star-particles", clip: 0, fromMs: 1000, seconds: 4, params: {}, ...over });

  test("an effect on an analysed clip passes", () => {
    expect(checkOp(effect(), clips, { tracks: analysed })).toBeUndefined();
  });

  test("a follows with no resolved track is refused with `no-track`, naming what to run", () => {
    const refusal = checkOp(effect({ clip: 1 }), clips, { tracks: analysed });
    expect(refusal?.code).toBe("no-track");
    expect(refusal?.message).toContain("landmarks");
    expect(checkOp(effect(), clips)?.code).toBe("no-track");
  });

  test("the sandwich needs the clip's matte", () => {
    const handsOnly = new Map([["clip-0000", new Set(["landmarks"] as const)]]);
    expect(checkOp(effect(), clips, { tracks: handsOnly })?.message).toContain("matte");
  });

  test("a clip that is not there, or a window past the clip's end, is refused", () => {
    expect(checkOp(effect({ clip: 5 }), clips, { tracks: analysed })?.code).toBe("no-such-shot");
    expect(checkOp(effect({ fromMs: 3000 }), clips, { tracks: analysed })?.code).toBe("past-the-end");
  });

  test("folds in order into `effects`; a film with none keeps no key", () => {
    expect(foldLog([effect()]).effects).toEqual([{ block: "star-particles", clip: 0, fromMs: 1000, seconds: 4, params: {} }]);
    expect("effects" in foldLog([])).toBe(false);
  });

  test("`overlay` refuses a block that follows a track: it has no clip to bind to", () => {
    const op = EditOp.parse({ op: "overlay", block: "star-particles", at: 1, seconds: 3 });
    const refusal = checkOp(op, clips, { tracks: analysed });
    expect(refusal?.code).toBe("no-track");
    expect(refusal?.message).toContain("effect");
  });
});
