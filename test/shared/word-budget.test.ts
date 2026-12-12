import { describe, expect, test } from "bun:test";
import { wordBudget } from "@shared/spoken-length.ts";
import { sectionPrompt } from "@shared/script-prompts.ts";
import { fitToWords } from "@shared/fit-length.ts";

/**
 * A "1-minute" request (run_mxk9x4jd, rocket) gave a 39 s film: each of two sections
 * was told "at most 75 words ... a short section is correct", the model wrote 77 words
 * in all, and kokoro says ~2.3 words a second. A ceiling is not a target.
 */
describe("the word target matches the minutes asked for", () => {
  test("one minute at the measured rate is about a minute of words, split evenly", () => {
    const b = wordBudget(1, 140, 2);
    expect(b).toEqual({ target: 140, perSection: 70, min: 119, max: 161 });
    // Spoken back at 140 a minute, the band is 51–69 s: a minute, within tolerance.
    expect(b.min / 140 * 60).toBeGreaterThanOrEqual(51);
    expect(b.max / 140 * 60).toBeLessThanOrEqual(69);
  });

  test("a short film is not padded up to a floor", () => {
    // It used to be max(60, …) a section: a ten-second film asked for 120 words.
    expect(wordBudget(10 / 60, 140, 2).perSection).toBe(12);
  });

  test("the section prompt aims at the target, and does not call a short section correct", () => {
    const p = sectionPrompt({
      title: "t", kind: "1-minute narrated video", sections: [{ heading: "a", covers: [] }, { heading: "b", covers: [] }],
      index: 0, written: [], words: 70, grounding: "",
    });
    expect(p).toContain("about 70 words");
    expect(p).toContain("60–81");
    expect(p).not.toMatch(/at most|short section is correct/iu);
  });

  test("the trim is the band's top, so a script inside the band is never cut", () => {
    const sentence = "One two three four five six seven eight nine ten.";
    const body = Array.from({ length: 16 }, () => sentence).join(" "); // 160 words
    expect(fitToWords(body, 140, 0.15)).toBe(body);
    expect(fitToWords(`${body} ${sentence}`, 140, 0.15).split(" ").length).toBe(160);
  });
});
