import { describe, expect, test } from "bun:test";
import { parseInstruction, type ShotFacts } from "@shared/edit-parse.ts";

/**
 * The deterministic half of the editor: instructions a regex handles better than a
 * 7B, which is most of the ones people actually type.
 *
 * Numbers and quoted text are exactly where a small model is weakest and a pattern is
 * exact, so this runs FIRST and the model is only asked what is left over. It also
 * means a working editor exists before any model work begins.
 *
 * `undefined` means "I cannot do this" — the caller escalates. Never a guess.
 */
const shots: ShotFacts[] = [
  { id: "shot-0000", durationMs: 4000, startMs: 0, cues: ["the", "city"] },
  { id: "shot-0001", durationMs: 6000, startMs: 4000, cues: ["forgot", "him"] },
  { id: "shot-0002", durationMs: 5000, startMs: 10000, cues: ["entirely"] },
];
const parse = (text: string) => parseInstruction(text, shots);

describe("shot references are 1-based, as the UI shows them", () => {
  test("shot 1 is the first shot", () => {
    expect(parse("cut shot 1")).toEqual({ op: "cut", shot: "shot-0000" });
  });

  test("shot 0 is refused rather than silently meaning the first", () => {
    expect(parse("cut shot 0")).toBeUndefined();
  });

  test("a shot past the end is refused, not clamped", () => {
    expect(parse("cut shot 99")).toBeUndefined();
  });
});

describe("retime", () => {
  test("an absolute target is taken literally", () => {
    expect(parse("make shot 2 seven seconds")).toEqual({ op: "retime", shot: "shot-0001", seconds: 7 });
  });

  test("the `shot 2 = 7s` form, which is the one that lands in a single pass", () => {
    expect(parse("shot 2 = 7s")).toEqual({ op: "retime", shot: "shot-0001", seconds: 7 });
  });

  test("a relative target is resolved against the shot's real duration", () => {
    // "two seconds longer" needs to know it is currently 6s. This is why the parser
    // takes the facts rather than working on the text alone.
    expect(parse("make shot 2 two seconds longer")).toEqual({
      op: "retime", shot: "shot-0001", seconds: 8,
    });
  });

  test("shorter works the same way", () => {
    expect(parse("make shot 3 1 second shorter")).toEqual({
      op: "retime", shot: "shot-0002", seconds: 4,
    });
  });

  test("a decimal is kept", () => {
    expect(parse("shot 1 = 2.5s")).toEqual({ op: "retime", shot: "shot-0000", seconds: 2.5 });
  });

  test("shortening to nothing is refused rather than emitted as zero", () => {
    expect(parse("make shot 1 10 seconds shorter")).toBeUndefined();
  });
});

describe("cut", () => {
  test.each(["cut shot 2", "delete shot 2", "remove shot 2", "drop shot 2"])("%s", (text) => {
    expect(parse(text)).toEqual({ op: "cut", shot: "shot-0001" });
  });
});

describe("motion", () => {
  test("zoom in and zoom out", () => {
    expect(parse("shot 1 zoom in")).toEqual({ op: "motion", shot: "shot-0000", preset: "zoomIn" });
    expect(parse("zoom out on shot 3")).toEqual({ op: "motion", shot: "shot-0002", preset: "zoomOut" });
  });

  test("pan left and right", () => {
    expect(parse("pan left on shot 2")).toMatchObject({ preset: "panLeft" });
    expect(parse("shot 2 pan right")).toMatchObject({ preset: "panRight" });
  });

  test("hold still", () => {
    expect(parse("shot 2 hold still")).toMatchObject({ op: "motion", preset: "still" });
  });
});

describe("level", () => {
  test("louder and quieter move by a fixed, visible step", () => {
    expect(parse("shot 2 louder")).toEqual({ op: "level", shot: "shot-0001", gainDb: 3 });
    expect(parse("make shot 2 quieter")).toEqual({ op: "level", shot: "shot-0001", gainDb: -3 });
  });

  test("an explicit dB value is taken literally", () => {
    expect(parse("shot 2 at -6db")).toEqual({ op: "level", shot: "shot-0001", gainDb: -6 });
  });
});

describe("caption", () => {
  test("quoted text replaces the word it names, and `was` is filled from the shot", () => {
    expect(parse('in shot 2 change "forgot" to "lost"')).toEqual({
      op: "caption", shot: "shot-0001", ordinal: 0, was: "forgot", text: "lost",
    });
  });

  test("the ordinal is the word's position inside its own shot", () => {
    expect(parse('in shot 1 change "city" to "town"')).toMatchObject({ ordinal: 1, was: "city" });
  });

  test("a word that is not in that shot is refused, so `was` is never invented", () => {
    expect(parse('in shot 1 change "forgot" to "lost"')).toBeUndefined();
  });
});

describe("what it refuses", () => {
  test.each([
    "make it punchier",
    "the bit where he's running in the rain should be longer",
    "fix the ending",
    "",
  ])("%p needs the model", (text) => {
    expect(parse(text)).toBeUndefined();
  });

  test("an instruction with no shot reference is refused rather than guessed", () => {
    expect(parse("make it seven seconds")).toBeUndefined();
  });
});

describe("spoken numbers past ten", () => {
  // Found by typing "make shot 3 twelve seconds" into the real editor: the table
  // stopped at ten, and the tests had all used "seven". A number a person would
  // obviously type must not fall through to the model.
  test.each([
    ["eleven", 11], ["twelve", 12], ["fifteen", 15], ["twenty", 20], ["thirty", 30],
  ])("%s seconds", (word, n) => {
    expect(parse(`make shot 2 ${word} seconds`)).toEqual({
      op: "retime", shot: "shot-0001", seconds: n,
    });
  });

  test("still works for the small ones", () => {
    expect(parse("make shot 2 three seconds")).toMatchObject({ seconds: 3 });
  });

  test("a word that is not a number is not silently treated as one", () => {
    expect(parse("make shot 2 ages seconds")).toBeUndefined();
  });
});
