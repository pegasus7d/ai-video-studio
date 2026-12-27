import { describe, expect, test } from "bun:test";
import { Edits, foldLog } from "@core/edits.ts";
import { mergeEdits } from "@core/merge-edits.ts";

/**
 * An edit made after a render is an edit to the film that render made. Only the new ops
 * were folded, so the second render of a chat put back what the first had changed.
 */
describe("mergeEdits", () => {
  test("clip ops run on after the ones already rendered", () => {
    const fade = { op: "transition", into: "clip-0001", kind: "crossfade", ms: 300 } as const;
    const trim = { op: "trim", clip: "clip-0000", edge: "end", toMs: 5000 } as const;
    expect(mergeEdits(foldLog([fade]), foldLog([trim])).clips).toEqual([fade, trim]);
  });

  test("a narrated film keeps the earlier shot's length when another shot changes, and the later word wins", () => {
    const was = foldLog([{ op: "retime", shot: "shot-0001", seconds: 7 }, { op: "level", shot: "shot-0001", gainDb: -3 }]);
    const m = mergeEdits(was, foldLog([{ op: "retime", shot: "shot-0001", seconds: 9 }, { op: "cut", shot: "shot-0003" }]));
    expect(m.shots).toEqual({ "shot-0001": { seconds: 9, gainDb: -3 }, "shot-0003": { cut: true } });
  });

  test("cutting a shot drops what was said about it before", () => {
    const was = foldLog([{ op: "title", shot: "shot-0001", text: "Hi", as: "title-card" }, { op: "retime", shot: "shot-0001", seconds: 7 }]);
    expect(mergeEdits(was, foldLog([{ op: "cut", shot: "shot-0001" }]))).toEqual(foldLog([{ op: "cut", shot: "shot-0001" }]));
  });

  test("a caption changed twice is still matched against the script's own words", () => {
    const was = foldLog([{ op: "caption", shot: "shot-0000", ordinal: 0, was: "teh", text: "the" }]);
    const m = mergeEdits(was, foldLog([{ op: "caption", shot: "shot-0000", ordinal: 0, was: "the", text: "THE" }]));
    expect(m.captions["shot-0000"]?.["0"]).toEqual({ was: "teh", text: "THE" });
  });

  test("nothing before: the document is what it was, so its hash is too", () => {
    const next = foldLog([{ op: "cut", shot: "shot-0001" }]);
    expect(JSON.stringify(mergeEdits(Edits.parse({}), next))).toBe(JSON.stringify(next));
  });
});
