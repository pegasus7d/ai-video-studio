import { describe, expect, test } from "bun:test";
import { fitToWords } from "@shared/fit-length.ts";

/**
 * A twenty-second reel must be about twenty seconds.
 *
 * Asked for ten seconds the model wrote seventy words and the film came out
 * thirty-eight; asked for twenty it wrote a hundred and twenty and the film came
 * out forty-five. The word budget was a request, and a 7B does not honour a
 * request for brevity — it has one register and it is "documentary".
 *
 * So the budget binds here, deterministically, at SENTENCE boundaries: a video
 * that stops mid-clause is worse than one that is a few seconds long. Nothing
 * about this belongs in a prompt.
 */
const words = (n: number): string =>
  Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

describe("fitToWords", () => {
  test("leaves a script that is already short enough alone", () => {
    const body = "One sentence here. Two sentence here.";
    expect(fitToWords(body, 100)).toBe(body);
  });

  test("drops whole sentences from the end until it fits", () => {
    const body = `${words(20)}. ${words(20)}. ${words(20)}.`;
    const out = fitToWords(body, 45);
    expect(out.split(/\s+/u).length).toBeLessThanOrEqual(45);
    expect(out.endsWith(".")).toBe(true);
  });

  test("never cuts mid-sentence", () => {
    const out = fitToWords(`${words(30)}. ${words(30)}.`, 35);
    expect(out).not.toContain("w29 w");
    expect(out.trim().endsWith(".")).toBe(true);
  });

  test("keeps the first sentence even when it alone is over budget", () => {
    // A film with no narration is worse than one a little long, and the opening
    // sentence is the one that establishes the subject.
    const out = fitToWords(`${words(60)}. ${words(10)}.`, 20);
    expect(out.split(/\s+/u).length).toBe(60);
  });

  test("allows a little overshoot rather than dropping a sentence to save two words", () => {
    // 10% — a sentence is the unit, and cutting one to land exactly on a number
    // costs more than it buys.
    const out = fitToWords(`${words(20)}. ${words(2)}.`, 21);
    expect(out.split(/\s+/u).length).toBe(22);
  });

  test("a budget of zero or less means no budget", () => {
    const body = `${words(50)}.`;
    expect(fitToWords(body, 0)).toBe(body);
  });

  test("blank in, blank out", () => {
    expect(fitToWords("   ", 10)).toBe("   ");
  });

  test("paragraph breaks survive, because sections are paragraphs", () => {
    const body = `${words(5)}.\n\n${words(5)}.`;
    expect(fitToWords(body, 100)).toContain("\n\n");
  });
});
