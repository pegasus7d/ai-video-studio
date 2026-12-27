import { describe, expect, test } from "bun:test";
import { clipWords, orderOf } from "@shared/clip-intent.ts";

/**
 * What a sentence about supplied clips asks for that needs no model: a transition at every
 * join, music, and the order. Whatever is not read whole is handed back as `rest`, for the
 * cutter — an instruction is never dropped in silence.
 */
const TWO = ["clip-0000", "clip-0001"];
const NAMES = ["clip1-juno.mp4", "clip2-spiderman.mp4"];
const read = (said: string, ids = TWO, names = NAMES) => clipWords(said, ids, names);
const fade = (ms = 500, into = "clip-0001") => ({ op: "transition" as const, into, kind: "crossfade" as const, ms });

describe("clipWords", () => {
  test("the owner's own sentence: order, shape and a short crossfade, nothing left over", () => {
    expect(read("Join these two clips into one vertical video: the Juno clip first, then the Spider-Man clip, with a short crossfade between them."))
      .toEqual({ ops: [fade(300)], rest: "" });
    expect(read("Make a vertical video from these two clips: the Juno clip first, then the Spider-Man clip, with a short crossfade between them."))
      .toEqual({ ops: [fade(300)], rest: "" });
  });

  test.each(["join these", "combine the clips", "merge both videos into one", "edit these together", "make one video from these reels please"])(
    "%p asks for nothing but the join", (said) => { expect(read(said)).toEqual({ ops: [], rest: "" }); });

  test("a transition goes into every clip but the first", () => {
    expect(read("join these with a crossfade", ["clip-0000", "clip-0001", "clip-0002"]).ops).toEqual([fade(), fade(500, "clip-0002")]);
  });

  test("other kinds, and a length that was said", () => {
    expect(read("join them with a dip to black").ops).toEqual([{ op: "transition", into: "clip-0001", kind: "dip", ms: 500 }]);
    expect(read("join them with a 0.8 second crossfade").ops).toEqual([fade(800)]);
    expect(read("join them, crossfade for 9 seconds").ops).toEqual([fade(1500)]);
  });

  test("music: how loud, what mood, beside a join or a fade, and off again", () => {
    const music = (more = {}) => ({ op: "music" as const, on: true, ...more });
    expect(read("add background music quietly")).toEqual({ ops: [music({ gainDb: -6 })], rest: "" });
    expect(read("join these and add some tense music").ops).toEqual([music({ mood: "tense" })]);
    expect(read("join these with a crossfade and background music")).toEqual({ ops: [fade(), music()], rest: "" });
    expect(read("make the music louder").ops).toEqual([music({ gainDb: 6 })]);
    expect(read("turn the music down").ops).toEqual([music({ gainDb: -6 })]);
    expect(read("remove the music").ops).toEqual([{ op: "music", on: false }]);
  });

  test("a clip's own music, and a music video, are not a bed", () => {
    for (const said of ["remove the music from the second clip", "mute the music in the Juno clip", "join these music videos"]) expect(read(said)).toEqual({ ops: [], rest: said });
  });

  test("“trim to 20 seconds” is the whole film, when the clips' lengths are known", () => {
    const at = (a: number, b: number) => [{ inMs: 0, durationMs: a, rate: 1 }, { inMs: 1000, durationMs: b, rate: 2 }];
    const to = (said: string, a: number, b: number) => clipWords(said, TWO, NAMES, at(a, b));
    expect(to("trim to 20 seconds", 7000, 20000)).toEqual({ ops: [{ op: "trim", clip: "clip-0001", edge: "end", toMs: 27000 }], rest: "" });
    expect(to("cut it down to 5s", 7000, 20000).ops).toEqual([{ op: "trim", clip: "clip-0000", edge: "end", toMs: 5000 }, { op: "delete", clip: "clip-0001" }]);
    expect(to("trim to 60 seconds", 7000, 20000)).toEqual({ ops: [], rest: "" });
    expect(read("trim to 20 seconds").rest).toBe("trim to 20 seconds");
  });

  test("“trim the first clip to 5 seconds” is its length; the 7B read it as its start", () => {
    const spans = [{ inMs: 0, durationMs: 7000, rate: 1 }, { inMs: 1000, durationMs: 20000, rate: 2 }];
    const to = (said: string) => clipWords(said, TWO, NAMES, spans);
    const ends = (clip: string, toMs: number) => ({ ops: [{ op: "trim" as const, clip, edge: "end" as const, toMs }], rest: "" });
    expect(to("trim the first clip to 5 seconds")).toEqual(ends("clip-0000", 5000));
    expect(to("cut clip 2 down to 5s")).toEqual(ends("clip-0001", 11000));
    expect(to("shorten the Spider-Man clip to 5 seconds")).toEqual(ends("clip-0001", 11000));
    // Which one, or longer than it is: not arithmetic any more.
    for (const said of ["trim the beach clip to 5 seconds", "trim the first clip to 9 seconds", "trim clip 7 to 2 seconds"]) expect(to(said).rest).toBe(said);
  });

  test("what it cannot read whole is handed on, word for word, and nothing is taken from it", () => {
    expect(read("join these with a crossfade, then trim the first clip to 5 seconds"))
      .toEqual({ ops: [fade()], rest: "trim the first clip to 5 seconds" });
    expect(read("join these and make the second one black and white").rest).toBe("make the second one black and white");
    expect(read("crossfade into the third clip")).toEqual({ ops: [], rest: "crossfade into the third clip" });
    expect(read("put the second clip first").rest).toBe("put the second clip first");
    expect(read("fade out at the end").ops).toEqual([]);
  });
});

describe("orderOf", () => {
  test("the order attached, when the words give none", () => {
    expect(orderOf("join these two", NAMES)).toEqual(NAMES);
    expect(orderOf("make the Spider-Man bit louder", NAMES)).toEqual(NAMES);
  });

  test("the order the words name them in", () => {
    expect(orderOf("the Spider-Man clip, then the Juno clip", NAMES)).toEqual([NAMES[1]!, NAMES[0]!]);
  });

  test("one named first goes first", () => {
    expect(orderOf("join these, spiderman first", NAMES)).toEqual([NAMES[1]!, NAMES[0]!]);
    expect(orderOf("start with Spider-Man", NAMES)).toEqual([NAMES[1]!, NAMES[0]!]);
  });

  test("`after` is not mention order: the attached order stands and the cutter is told", () => {
    const said = "put the Spider-Man clip after the Juno clip";
    expect(orderOf(said, NAMES)).toEqual(NAMES);
    expect(clipWords(said, TWO, NAMES).rest).toBe(said);
  });
});

test("“put the Spider-Man clip first” needs no model, once there is a film to reorder", () => {
  const ids = ["clip-0000", "clip-0001"], names = ["clip1-juno.mp4", "clip2-spiderman.mp4"];
  const spans = ids.map(() => ({ inMs: 0, durationMs: 5000, rate: 1 }));
  const read = (said: string) => clipWords(said, ids, names, spans);
  const first = { ops: [{ op: "move", clip: "clip-0001", after: "start" }], rest: "" } as const;
  expect(read("put the Spider-Man clip first")).toEqual(first as never);
  expect(read("move the second clip to the start")).toEqual(first as never);
  expect(read("put the first clip at the end")).toEqual({ ops: [{ op: "move", clip: "clip-0000", after: "clip-0001" }], rest: "" });
  expect(read("put the title card first").rest).toBe("put the title card first");
});
