import { describe, expect, test } from "bun:test";
import { sentenceBrief } from "@shared/script-prompts.ts";

/**
 * A beat is an image, so the number of images is a number of SENTENCES.
 *
 * Asked for "a 20 second reel with four images", the pipeline produced two
 * shots. The debug trace said why: the script came back at 42 words in two
 * sentences, so there were only two beats to be had, and the second section of
 * the outline had been trimmed away entirely.
 *
 * Trimming is a backstop, not a plan. If the brief says four images, the model
 * should be asked for four sentences — the instruction is the lever, and this
 * is a case where the right instruction removes the need to cut anything.
 */
describe("sentenceBrief", () => {
  test("asks for one sentence per image", () => {
    expect(sentenceBrief(4)).toContain("4 sentences");
  });

  test("says one sentence in the singular, because the model reads it", () => {
    expect(sentenceBrief(1)).toContain("1 sentence");
    expect(sentenceBrief(1)).not.toContain("sentences");
  });

  test("is empty when nobody asked for a count", () => {
    expect(sentenceBrief(0)).toBe("");
    expect(sentenceBrief(undefined)).toBe("");
  });

  test("explains WHY, because a bare count reads as a style note", () => {
    // Without the reason the model writes four sentences of equal weight and
    // ignores that each one has to be a picture.
    expect(sentenceBrief(3).toLowerCase()).toContain("image");
  });

  test("does not demand an exact count it cannot enforce", () => {
    // A 7B asked for EXACTLY four writes four and pads the fourth. "About" with
    // a deterministic trim behind it beats a promise neither side can keep.
    expect(sentenceBrief(4).toLowerCase()).toMatch(/about|roughly|around/u);
  });
});
