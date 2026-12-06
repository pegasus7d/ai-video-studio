import { describe, expect, test } from "bun:test";
import { groupIntoLines } from "@shared/composition/caption-lines.ts";

/**
 * Words become LINES, with the spoken word lit.
 *
 * The browser renderer put one word on screen at a time — "light", alone, in the
 * middle of a 1920x1080 frame — because the IR has one cue per word and the
 * composition rendered exactly that. It reads as a fault, not as a subtitle: a
 * viewer cannot see where they are in the sentence, and a word that is on screen
 * for 0.16s is a flash.
 *
 * Every reel that does this well shows a phrase and highlights the current word.
 * The grouping is deterministic and belongs nowhere near a model.
 */
const cue = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs });

const sentence = [
  cue("The", 0, 380), cue("deep", 380, 640), cue("sea", 640, 880),
  cue("begins", 880, 1320), cue("at", 1320, 1520), cue("depths", 1520, 1820),
  cue("below", 1820, 2220), cue("200", 2220, 2760), cue("meters,", 2760, 3060),
];

describe("grouping", () => {
  test("puts several words on screen instead of one", () => {
    const lines = groupIntoLines(sentence, { maxWords: 5 });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines[0]?.words.length).toBeGreaterThan(1);
  });

  test("never more than the line length asked for", () => {
    for (const line of groupIntoLines(sentence, { maxWords: 4 })) {
      expect(line.words.length).toBeLessThanOrEqual(4);
    }
  });

  test("keeps every word, in order", () => {
    const words = groupIntoLines(sentence, { maxWords: 4 }).flatMap((l) => l.words);
    expect(words.map((w) => w.text)).toEqual(sentence.map((c) => c.text));
  });

  test("a line lasts from its first word to its last", () => {
    const [first] = groupIntoLines(sentence, { maxWords: 3 });
    expect(first?.startMs).toBe(0);
    expect(first?.endMs).toBe(880);
  });

  test("breaks at a pause, because a sentence ending is a line ending", () => {
    // 600ms of silence between "meters," and "where" — the gap Whisper leaves
    // at a sentence boundary in a real run.
    const across = [...sentence, cue("where", 3660, 3820), cue("light", 3820, 4140)];
    const lines = groupIntoLines(across, { maxWords: 9, maxGapMs: 400 });
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.at(-1)?.words.map((w) => w.text)).toEqual(["where", "light"]);
  });

  test("breaks after terminal punctuation even without a pause", () => {
    const run = [cue("one.", 0, 200), cue("Two", 200, 400), cue("three", 400, 600)];
    const lines = groupIntoLines(run, { maxWords: 9, maxGapMs: 400 });
    expect(lines[0]?.words.map((w) => w.text)).toEqual(["one."]);
  });

  test("no cues is no lines, not one empty line", () => {
    expect(groupIntoLines([], {})).toEqual([]);
  });
});

describe("the word being spoken", () => {
  test("each word keeps its own timing, so one can be lit at a time", () => {
    const [line] = groupIntoLines(sentence, { maxWords: 3 });
    expect(line?.words[1]).toMatchObject({ text: "deep", startMs: 380, endMs: 640 });
  });

  test("a line holds until its last word ends, not until the next line starts", () => {
    // Otherwise the line vanishes on the final word, which is the one a viewer
    // is still reading.
    const lines = groupIntoLines(sentence, { maxWords: 3 });
    expect(lines[0]?.endMs).toBe(lines[0]?.words.at(-1)?.endMs);
  });
});
