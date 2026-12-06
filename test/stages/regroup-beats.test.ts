import { describe, expect, test } from "bun:test";
import { splitIntoBeats } from "@stages/beats/split.ts";

/**
 * "A ten second reel with three images."
 *
 * A beat is one image, so the number of images IS the number of beats, and the
 * person asking for three should get three. Regrouped, never truncated: cutting
 * at the third sentence would silently throw away the rest of the narration, and
 * the video would end mid-story with no error anywhere.
 *
 * It matters for iteration more than for art. Fourteen beats is fourteen FLUX
 * images at eighty seconds each — nineteen minutes before anyone can look at a
 * change to the renderer.
 */
const THREE = "One sentence. Two sentence. Three sentence.";
const SIX = "A. B. C. D. E. F.";

describe("without a target", () => {
  test("one beat per sentence, as before", () => {
    expect(splitIntoBeats(THREE)).toHaveLength(3);
  });
});

describe("with a target", () => {
  test("gives exactly that many", () => {
    expect(splitIntoBeats(SIX, { beats: 3 })).toHaveLength(3);
  });

  test("keeps every word — merging, not cutting", () => {
    const text = splitIntoBeats(SIX, { beats: 2 }).map((b) => b.text).join(" ");
    for (const letter of ["A.", "B.", "C.", "D.", "E.", "F."]) {
      expect(text).toContain(letter);
    }
  });

  test("spreads them evenly rather than leaving one sentence alone at the end", () => {
    const beats = splitIntoBeats(SIX, { beats: 3 });
    expect(beats.map((b) => b.text.split(" ").length)).toEqual([2, 2, 2]);
  });

  test("asking for more beats than there are sentences gives what there is", () => {
    // Splitting a sentence mid-clause to hit a number would put an image change
    // in the middle of a phrase, which is the thing the splitter already guards.
    expect(splitIntoBeats(THREE, { beats: 10 })).toHaveLength(3);
  });

  test("asking for one gives one, holding the whole script", () => {
    const beats = splitIntoBeats(SIX, { beats: 1 });
    expect(beats).toHaveLength(1);
    expect(beats[0]?.text).toBe("A. B. C. D. E. F.");
  });

  test("zero or less means no target, not an empty video", () => {
    expect(splitIntoBeats(THREE, { beats: 0 })).toHaveLength(3);
  });

  test("the ids stay dense and in order, because downstream indexes by them", () => {
    const beats = splitIntoBeats(SIX, { beats: 3 });
    expect(beats.map((b) => b.index)).toEqual([0, 1, 2]);
    expect(beats.map((b) => b.id)).toEqual(["beat-0000", "beat-0001", "beat-0002"]);
  });
});
