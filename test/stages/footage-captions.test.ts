import { describe, expect, test } from "bun:test";
import type { ClipOpInput, ClipOp } from "@core/clip-ops.ts";
import { TimelineV2 } from "@core/timeline.ts";
import { whyUncaptioned } from "@shared/clip-said.ts";
import { buildFootage } from "@stages/compose/footage.ts";

/** Captions on joined clips are the words each clip already has, where the edit put them. */
const canvas = { width: 1080, height: 1920, fps: 24 };
const word = (word: string, startMs: number, endMs: number) => ({ word, startMs, endMs });
const pim = { assetId: "clip-0000", name: "pim.mp4", durationMs: 4000, hasAudio: true, words: [word("Pim,", 1000, 1300), word("watch", 1300, 1600), word("this!", 1600, 2000)] };
const juno = { assetId: "clip-0001", name: "juno.mp4", durationMs: 3000, hasAudio: true, words: [word("I", 500, 600), word("will", 600, 900), word("jump.", 900, 1400)] };
const film = (ops: ClipOpInput[] = [], clips: Parameters<typeof buildFootage>[0]["clips"] = [pim, juno]) =>
  buildFootage({ canvas, clips, assets: { "clip-0000": "a.mp4", "clip-0001": "b.mp4" }, clipOps: ops as ClipOp[] });
const cues = (t: TimelineV2) => t.segments[0]!.captions.cues.map((c) => [c.text, c.startMs, c.endMs]);

describe("captions on joined clips", () => {
  test("each word where it is heard: after a trim, and after the clips change places", () => {
    expect(cues(film())).toEqual([["Pim,", 1000, 1300], ["watch", 1300, 1600], ["this!", 1600, 2000], ["I", 4500, 4600], ["will", 4600, 4900], ["jump.", 4900, 5400]]);
    const t = film([{ op: "trim", clip: "clip-0000", edge: "start", toMs: 900 }, { op: "move", clip: "clip-0001", after: "start" }]);
    expect(cues(t)).toEqual([["I", 500, 600], ["will", 600, 900], ["jump.", 900, 1400], ["Pim,", 3100, 3400], ["watch", 3400, 3700], ["this!", 3700, 4100]]);
    expect(() => TimelineV2.parse(t)).not.toThrow();
  });

  test("a word that was cut is not written, nor one mostly cut, nor a muted clip's", () => {
    const left = (ops: ClipOpInput[]) => cues(film(ops)).map(([w]) => w);
    expect(left([{ op: "cut_words", clip: "clip-0000", remove: "watch" }])).toEqual(["Pim,", "this!", "I", "will", "jump."]);
    expect(left([{ op: "trim", clip: "clip-0000", edge: "end", toMs: 1650 }])).toEqual(["Pim,", "watch", "I", "will", "jump."]);
    expect(left([{ op: "audio", clip: "clip-0000", keep: false }])).toEqual(["I", "will", "jump."]);
  });

  test("two people at once in a crossfade: the words follow each other and the film still parses", () => {
    const t = film([{ op: "trim", clip: "clip-0000", edge: "end", toMs: 2000 }, { op: "trim", clip: "clip-0001", edge: "start", toMs: 500 }, { op: "transition", into: "clip-0001", kind: "crossfade", ms: 400 }]);
    expect(() => TimelineV2.parse(t)).not.toThrow();
    expect(cues(t).length).toBeGreaterThan(4);
  });

  test("a clip that already shows its own words gets no second set over them", () => {
    const written = { ...juno, measured: { written: ["will", "jump"] } };
    expect(cues(film([], [pim, written])).map(([w]) => w)).toEqual(["Pim,", "watch", "this!"]);
    // A sign in the picture is not a caption.
    expect(cues(film([], [pim, { ...juno, measured: { written: ["TAXI", "jump"] } }]))).toHaveLength(6);
  });

  test("when there is nothing to write, it says why", () => {
    expect(whyUncaptioned(film())).toBeUndefined();
    expect(whyUncaptioned(film([], [{ ...pim, words: [] }]))).toContain("Nobody speaks");
    expect(whyUncaptioned(film([], [{ ...juno, assetId: "clip-0000", measured: { written: ["will", "jump"] } }]))).toContain("already show");
  });
});
