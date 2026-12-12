import { describe, expect, test } from "bun:test";
import { checkClipOps } from "@shared/edit-check.ts";
import type { ClipOpInput as ClipOp } from "@core/clip-ops.ts";
import { TimelineV2 } from "@core/timeline.ts";
import { buildFootage } from "@stages/compose/footage.ts";

/**
 * Clip ops on a footage film (plan 07 §4.4, S7): each is applied to the film it was
 * read against and refused — with a stable code — before anything is staged. The
 * gate a 7B most needs is the preserve-set: whatever the ops do, nothing the
 * instruction did not name may change.
 *
 * The base track ripples by construction (clips end to end, as compose lays them), so
 * a trim cannot overlap its neighbour; the overlap a clip op CAN cause is an overlay
 * outliving the clip it sits over, and that is what is refused.
 */
const w = (word: string, startMs: number, endMs: number) => ({ word, startMs, endMs });
const film = buildFootage({
  canvas: { width: 1280, height: 720, fps: 30 },
  assets: { "clip-0000": "a.mp4", "clip-0001": "b.mp4", "clip-0002": "c.mp4" },
  clips: [
    { assetId: "clip-0000", durationMs: 10_000, hasAudio: true,
      words: [w("So", 500, 800), w("um,", 900, 1400), w("this", 1500, 1800), w("is", 1850, 2000),
        w("the", 4000, 4200), w("beach.", 4250, 4900)] },
    { assetId: "clip-0001", durationMs: 8000, hasAudio: true },
    { assetId: "clip-0002", durationMs: 6000, hasAudio: false },
  ],
});
const run = (ops: ClipOp[], instruction = "") => checkClipOps(film, ops, instruction);
const ok = (ops: ClipOp[], instruction = ""): TimelineV2 => {
  const r = run(ops, instruction);
  if (!r.ok) throw new Error(`refused: ${r.refusal.code} ${r.refusal.message}`);
  return TimelineV2.parse(r.timeline);
};
const code = (ops: ClipOp[], instruction = "") => {
  const r = run(ops, instruction);
  return r.ok ? "accepted" : r.refusal.code;
};
const shots = (t: TimelineV2) => t.segments[0]!.shots;
const video = (t: TimelineV2, id: string) => {
  const e = shots(t).find((s) => s.id === id)?.elements[0];
  if (e?.kind !== "video") throw new Error(`no clip ${id}`);
  return e;
};

describe("trim", () => {
  test("trimming a clip's start moves its in-point and ripples what follows, sound and all", () => {
    const t = ok([{ op: "trim", clip: "clip-0001", edge: "start", toMs: 2000 }]);
    expect(video(t, "clip-0001")).toMatchObject({ inMs: 2000, durationMs: 6000 });
    expect(shots(t).map((s) => s.startMs)).toEqual([0, 10_000, 16_000]);
    expect(t.audio.find((a) => a.linkId === "clip-0001-v")).toMatchObject({ startMs: 10_000, inMs: 2000, outMs: 8000 });
  });

  test("a trim past the end of the source is refused, not clamped", () => {
    expect(code([{ op: "trim", clip: "clip-0002", edge: "end", toMs: 9000 }])).toBe("overrun");
  });

  test("a clip that is not in the film is refused by name", () => {
    expect(code([{ op: "trim", clip: "clip-0009", edge: "end", toMs: 1000 }])).toBe("no-such-clip");
  });
});

describe("cut_words", () => {
  test("a range that starts inside a word is refused", () => {
    expect(code([{ op: "cut_words", clip: "clip-0000", remove: { fromMs: 1000, toMs: 1500 } }])).toBe("inside-word");
  });

  test("fillers come out and the clip is spliced around them", () => {
    const t = ok([{ op: "cut_words", clip: "clip-0000", remove: "fillers" }]);
    const pieces = shots(t).filter((s) => s.id.startsWith("clip-0000"));
    expect(pieces.map((s) => video(t, s.id).inMs)).toEqual([0, 1400]);
    expect(shots(t).at(-1)!.startMs).toBe(10_000 - 500 + 8000);
  });

  test("a quoted phrase is cut at its word boundaries", () => {
    const t = ok([{ op: "cut_words", clip: "clip-0000", remove: "the beach" }]);
    const pieces = shots(t).filter((s) => s.id.startsWith("clip-0000"));
    expect(pieces.map((s) => [video(t, s.id).inMs, video(t, s.id).inMs + s.durationMs])).toEqual([[0, 4000], [4900, 10_000]]);
  });

  test("a clip with no transcript cannot be cut by words", () => {
    expect(code([{ op: "cut_words", clip: "clip-0002", remove: "fillers" }])).toBe("no-transcript");
  });
});

describe("the preserve-set gate", () => {
  test("an op batch that moves an unnamed clip is refused as collateral", () => {
    const r = run([
      { op: "move", clip: "clip-0002", after: "start" },
      { op: "move", clip: "clip-0001", after: "start" },
    ], "put clip 3 first");
    expect(r.ok ? "accepted" : r.refusal.code).toBe("collateral");
    expect(r.ok ? "" : r.refusal.message).toContain("clip-0001");
  });

  test("the same move alone is accepted, and only the named clip changes place", () => {
    const t = ok([{ op: "move", clip: "clip-0002", after: "start" }], "put clip 3 first");
    expect(shots(t).map((s) => s.id)).toEqual(["clip-0002", "clip-0000", "clip-0001"]);
  });

  test("an op on a clip the instruction did not name is collateral", () => {
    expect(code([{ op: "speed", clip: "clip-0000", rate: 2 }], "speed up clip 2")).toBe("collateral");
  });
});

describe("speed, sound, overlays, transitions", () => {
  test("double speed halves the clip and drops its sound, which cannot play at 2x", () => {
    const t = ok([{ op: "speed", clip: "clip-0001", rate: 2 }]);
    expect(video(t, "clip-0001")).toMatchObject({ rate: 2, durationMs: 4000, keepAudio: false });
    expect(t.audio.some((a) => a.linkId === "clip-0001-v")).toBe(false);
  });

  test("muting a clip removes its source track and nothing else", () => {
    const t = ok([{ op: "audio", clip: "clip-0000", keep: false }]);
    expect(t.audio.map((a) => a.linkId)).toEqual(["clip-0001-v"]);
  });

  test("a clip with no sound cannot be given its sound back", () => {
    expect(code([{ op: "audio", clip: "clip-0002", keep: true }])).toBe("no-sound");
  });

  test("picture-in-picture is a silent overlay in a named slot, over the named clip", () => {
    const t = ok([{ op: "place", asset: "clip-0002", over: "clip-0001", slot: "bottomRight", seconds: 4 }]);
    const pip = t.segments[0]!.overlays[0]!;
    expect(pip).toMatchObject({ kind: "video", assetId: "clip-0002", startMs: 10_000, durationMs: 4000, keepAudio: false });
    expect(pip.frame.x).toBeGreaterThan(0.5);
  });

  test("an overlay longer than the clip it is over is refused", () => {
    expect(code([{ op: "place", asset: "clip-0002", over: "clip-0001", slot: "bottomRight", seconds: 9 }])).toBe("overlap");
  });

  test("an overlay moves with its clip when an earlier clip is trimmed", () => {
    const t = ok([
      { op: "place", asset: "clip-0002", over: "clip-0001", slot: "topLeft", seconds: 3 },
      { op: "trim", clip: "clip-0000", edge: "end", toMs: 6000 },
    ]);
    expect(t.segments[0]!.overlays[0]!.startMs).toBe(6000);
  });

  test("a crossfade lands on the boundary into the named clip", () => {
    const t = ok([{ op: "transition", into: "clip-0001", kind: "crossfade", ms: 600 }]);
    expect(shots(t)[1]!.transitionIn).toEqual({ kind: "crossfade", durationMs: 600 });
  });
});
