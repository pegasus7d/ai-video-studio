import { describe, expect, test } from "bun:test";
import { coverage, cutPoints, groupLines } from "@shared/tts-groups.ts";

/**
 * Maya 2 speaks lines grouped (~3 a call, never under 6 words: very short prompts are its weak
 * spot), then the group's audio is cut back into one clip per shot at the pauses whisper
 * found between lines, so captions and shots still line up one line to one shot (ADR 0032).
 */
const LINES = [
  "एक चींटी पहाड़ नहीं हिला सकती।", "लेकिन एक टीम हिला सकती है।", "ज़िंदगी मुश्किल होती है।",
  "मुश्किलें बड़ी लगती हैं।", "उन्हें छोटे कदमों में तोड़ो।", "गिरो, सीखो, फिर से धक्का दो।",
  "मदद माँगना कमज़ोरी नहीं, ताक़त है।", "तो मत कहो, मैं नहीं कर सकता।", "कहो, मुश्किल है, पर मैं कोशिश करता रहूँगा।",
];

describe("groupLines", () => {
  test("nine lines go as three calls of three, in order", () => {
    expect(groupLines(LINES)).toEqual([[0, 1, 2], [3, 4, 5], [6, 7, 8]]);
  });

  test("a short last group (under 6 words) joins the one before it", () => {
    expect(groupLines(["one two three four five six.", "seven eight nine.", "ten eleven twelve.", "tail."])).toEqual([[0, 1, 2, 3]]);
  });

  test("a group stops before 40 words, so the check hears one whisper window (30 s) of it", () => {
    const line = (n: number): string => Array.from({ length: n }, () => "शब्द").join(" ");
    expect(groupLines([line(20), line(20), line(5), line(30)])).toEqual([[0, 1], [2, 3]]);
    // A short tail is not worth going over for: it is spoken alone.
    expect(groupLines([line(38), line(4)])).toEqual([[0], [1]]);
  });

  test("a line over the limit is still spoken, alone", () => {
    const long = Array.from({ length: 55 }, () => "शब्द").join(" ");
    expect(groupLines([long, "दो शब्द और यहाँ छह हैं।"])).toEqual([[0], [1]]);
  });

  test("a single short line still goes alone when it is all there is", () => {
    expect(groupLines(["अकेली।"])).toEqual([[0]]);
  });
});

describe("cutPoints", () => {
  const w = (word: string, startMs: number, endMs: number) => ({ word, startMs, endMs });

  test("cuts in the pause between lines, not inside one", () => {
    const words = [
      w("एक", 0, 300), w("चींटी", 300, 700), w("नहीं।", 700, 1100),          // line 1
      w("लेकिन", 1600, 1900), w("एक", 1900, 2000), w("टीम", 2000, 2400),  // line 2 (500 ms pause before)
      w("है।", 2400, 2700),
    ];
    // A within-line gap (none here) never wins over the sentence pause.
    expect(cutPoints(["एक चींटी नहीं।", "लेकिन एक टीम है।"], words)).toEqual([1350]);
  });

  test("whisper splitting a word differently still finds the pause by length", () => {
    const words = [w("एक", 0, 300), w("ची", 300, 500), w("ंटी", 500, 700), w("नहीं।", 700, 1100), w("लेकिन", 1600, 1900), w("टीम", 1900, 2300)];
    expect(cutPoints(["एक चींटी नहीं।", "लेकिन टीम"], words)).toEqual([1350]);
  });

  test("one line has nothing to cut", () => {
    expect(cutPoints(["एक"], [w("एक", 0, 300)])).toEqual([]);
  });
});

describe("coverage", () => {
  test("whisper heard all of it", () => {
    expect(coverage(LINES.slice(0, 3).join("\n"), LINES.slice(0, 3).join(" ").split(" "))).toBeGreaterThan(0.95);
  });

  test("the Ishwari failure: the last line never spoken is caught", () => {
    expect(coverage(LINES.slice(6, 9).join("\n"), LINES.slice(6, 8).join(" ").split(" "))).toBeLessThan(0.75);
  });
});
