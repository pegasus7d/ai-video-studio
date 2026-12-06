import { describe, expect, test } from "bun:test";
import { groupIntoLines } from "@shared/composition/caption-lines.ts";
import { THRESHOLDS } from "@shared/film-check/rules.ts";

/**
 * A line nobody can read is worse than no line.
 *
 * The film check over eight real films found 29 caption faults in 65 — the
 * largest single category by far. Three rules, one cause: the grouper split on
 * words and pauses and never asked whether the result could be READ.
 *
 *   caption_flash     a line on screen 1380ms that needs 1500ms
 *   caption_overfull  more than 42 characters on one line
 *   caption_at_zero   a caption already there when the film starts
 *
 * The floors are HyperFrames': 0.4s for two words or fewer, otherwise
 * 0.75 × (0.5s + 0.3s a word). The fix is to make the grouper obey the same
 * numbers the check judges it by — a line too brief to read joins its
 * neighbour instead of being emitted.
 */
const c = THRESHOLDS.captions;
const cue = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs });

describe("a line too brief to read", () => {
  test("joins the line beside it rather than flashing", () => {
    // Two lines of four and three words, each too brief alone.
    const lines = groupIntoLines([
      cue("its", 0, 150), cue("beacon", 150, 300), cue("piercing", 300, 450),
      cue("and", 700, 900), cue("the", 900, 1100), cue("night", 1100, 1400),
    ], {});
    expect(lines).toHaveLength(1);
    expect(lines[0]?.words).toHaveLength(6);
  });

  test("stops joining at the cap, because some speech is simply fast", () => {
    // Seven words in 1.4s cannot be laid out so every line holds its floor:
    // one line of seven needs 1950ms and only 1400 exist. The grouper joins as
    // far as the caps allow and no further — and the CHECK must not then
    // report a fault nobody can fix, which is why `caption_flash` exempts a
    // line already at a cap.
    const lines = groupIntoLines(
      Array.from({ length: 7 }, (_, i) => cue(`w${i}`, i * 200, i * 200 + 190)), {},
    );
    expect(lines[0]?.words).toHaveLength(6);
    expect(lines.flatMap((l) => l.words)).toHaveLength(7);
  });

  test("the last line is allowed to be short, because nothing follows it", () => {
    // Joining it backwards would make the PREVIOUS line overfull; a short final
    // line is a different finding with a different fix (hold the last shot).
    const lines = groupIntoLines([
      cue("one", 0, 400), cue("two", 400, 800), cue("three", 800, 1200),
      cue("four", 1200, 1600), cue("five", 1600, 2000), cue("six", 2000, 2400),
      cue("seven", 3000, 3100),
    ], {});
    expect(lines.length).toBeGreaterThan(1);
  });

  test("merging never makes a line longer than the cap", () => {
    const cues = Array.from({ length: 12 }, (_, i) => cue(`w${i}`, i * 120, i * 120 + 110));
    for (const l of groupIntoLines(cues, {})) {
      expect(l.words.length).toBeLessThanOrEqual(c.maxWords);
    }
  });
});

describe("a line too long to take in", () => {
  test("breaks on characters, not only on words", () => {
    // Six short words are fine; six long ones are not — 42 characters is the cap.
    const long = ["extraordinary", "circumstances", "surrounding", "the", "unprecedented", "discovery"];
    const cues = long.map((w, i) => cue(w, i * 500, i * 500 + 450));
    for (const l of groupIntoLines(cues, {})) {
      expect(l.words.map((w) => w.text).join(" ").length).toBeLessThanOrEqual(c.maxChars);
    }
  });

  test("a single word longer than the cap is still its own line, not dropped", () => {
    const lines = groupIntoLines([cue("supercalifragilisticexpialidociousandthensome", 0, 900)], {});
    expect(lines).toHaveLength(1);
  });
});

describe("what was already right stays right", () => {
  test("a pause still breaks a line", () => {
    const lines = groupIntoLines([
      cue("one", 0, 400), cue("two", 400, 800),
      cue("three", 2000, 2400), cue("four", 2400, 2800),
    ], {});
    expect(lines.length).toBe(2);
  });

  test("every word survives, in order", () => {
    const cues = Array.from({ length: 9 }, (_, i) => cue(`w${i}`, i * 300, i * 300 + 250));
    const words = groupIntoLines(cues, {}).flatMap((l) => l.words.map((w) => w.text));
    expect(words).toEqual(cues.map((x) => x.text));
  });

  test("terminal punctuation still ends a line", () => {
    const lines = groupIntoLines([
      cue("end.", 0, 500), cue("next", 500, 900), cue("one", 900, 1400),
    ], {});
    expect(lines[0]?.words.map((w) => w.text)).toEqual(["end."]);
  });
});
