import { describe, expect, test } from "bun:test";
import { ClipOp } from "@core/clip-ops.ts";
import { EditOp, foldLog, isClipOp } from "@core/edits.ts";
import { buildFootage } from "@stages/compose/footage.ts";
import { checkClipOps, checkEffect, checkOp } from "@shared/edit-check.ts";

/**
 * `effect` (plan 07 §4.7, S13, ADR 0025): a reactive block on one clip of a footage
 * film. A clip op, like `place`: it names a clip by its stable id, rides the clip-op
 * log, and changes no clip; refused when something it follows has no resolved track.
 */
const film = buildFootage({ canvas: { width: 320, height: 180, fps: 30 }, assets: { "clip-0000": "a.mp4", "clip-0001": "b.mp4" }, clips: [
  { assetId: "clip-0000", durationMs: 6000, hasAudio: false },
  { assetId: "clip-0001", durationMs: 5000, hasAudio: false },
] });
const analysed = new Map([["clip-0000", new Set(["landmarks", "matte"] as const)], ["clip-0001", new Set(["matte"] as const)]]);
const effect = (over: Record<string, unknown> = {}) => ClipOp.parse({ op: "effect", block: "star-particles", clip: "clip-0000", fromMs: 1000, seconds: 4, ...over });
const asEffect = (op: ClipOp) => op as Extract<ClipOp, { op: "effect" }>;

describe("effect", () => {
  test("is a clip op: it rides the clip-op log, not the narrated fold", () => {
    expect(isClipOp(EditOp.parse({ op: "effect", block: "star-particles", clip: "clip-0000", fromMs: 0, seconds: 2 }))).toBe(true);
    expect(foldLog([effect()]).clips).toEqual([effect()]);
  });

  test("an effect on an analysed clip passes, and changes no clip", () => {
    const checked = checkClipOps(film, [effect()]);
    expect(checked.ok && checked.timeline.segments[0]!.shots).toEqual(film.segments[0]!.shots);
    expect(checkEffect(asEffect(effect()), film, { tracks: analysed })).toBeUndefined();
  });

  test("a follows with no resolved track is refused with `no-track`, naming what to run", () => {
    const refusal = checkEffect(asEffect(effect({ clip: "clip-0001" })), film, { tracks: analysed });
    expect(refusal?.code).toBe("no-track");
    expect(refusal?.message).toContain("landmarks");
    expect(checkEffect(asEffect(effect()), film, {})?.code).toBe("no-track");
  });

  test("the sandwich needs the clip's matte", () => {
    const handsOnly = new Map([["clip-0000", new Set(["landmarks"] as const)]]);
    expect(checkEffect(asEffect(effect()), film, { tracks: handsOnly })?.message).toContain("matte");
  });

  test("a clip that is not there, or a window past the clip's end, is refused", () => {
    const missing = checkClipOps(film, [effect({ clip: "clip-0009" })]);
    expect(!missing.ok && missing.refusal.code).toBe("no-such-clip");
    const past = checkClipOps(film, [effect({ fromMs: 3000 })]);
    expect(!past.ok && past.refusal.code).toBe("overrun");
  });

  test("`overlay` refuses a block that follows a track: it has no clip to bind to", () => {
    const op = EditOp.parse({ op: "overlay", block: "star-particles", at: 1, seconds: 3 });
    const refusal = checkOp(op as Exclude<EditOp, ClipOp>, [{ id: "shot-0000", startMs: 0, durationMs: 6000, cues: [] }]);
    expect(refusal?.code).toBe("no-track");
    expect(refusal?.message).toContain("effect");
  });
});
