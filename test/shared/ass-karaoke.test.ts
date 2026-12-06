import { describe, expect, test } from "bun:test";
import { buildAss, groupIntoLines } from "@shared/ass.ts";
import type { CaptionCue } from "@core/timeline.ts";

/**
 * Karaoke captions: the spoken word highlighted as it is said.
 *
 * Expressible with no new data, because Whisper already gives word-level timings and
 * compose already emits one cue per word (`stages/compose/build.ts`). ASS does the
 * rest with `\k`, which takes a duration in CENTIseconds — a unit mistake there is
 * a highlight that drifts further from the voice with every word.
 *
 * Off by default. The plain mode is what every video so far has used, and a caption
 * style is a taste decision, not an upgrade.
 */
const cue = (text: string, startMs: number, endMs: number): CaptionCue => ({ text, startMs, endMs });

const words = [
  cue("In", 0, 300),
  cue("June", 300, 800),
  cue("nineteen", 800, 1400),
  cue("twenty-four", 1400, 2000),
];

describe("groupIntoLines", () => {
  test("gathers consecutive word cues into one line", () => {
    // Karaoke needs a LINE on screen with the current word lit, not one word alone.
    const lines = groupIntoLines(words, { maxChars: 40, maxGapMs: 400 });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.words.map((w) => w.text)).toEqual(["In", "June", "nineteen", "twenty-four"]);
  });

  test("a line spans from its first word's start to its last word's end", () => {
    const [line] = groupIntoLines(words, { maxChars: 40, maxGapMs: 400 });
    expect(line?.startMs).toBe(0);
    expect(line?.endMs).toBe(2000);
  });

  test("breaks on a long silence, because that is a new sentence to a listener", () => {
    const withGap = [...words, cue("Later", 5000, 5400)];
    expect(groupIntoLines(withGap, { maxChars: 80, maxGapMs: 400 })).toHaveLength(2);
  });

  test("breaks before a line grows past what fits on screen", () => {
    const many = Array.from({ length: 12 }, (_, i) => cue("elephant", i * 300, i * 300 + 300));
    const lines = groupIntoLines(many, { maxChars: 30, maxGapMs: 400 });
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l.words.map((w) => w.text).join(" ").length).toBeLessThanOrEqual(30);
  });

  test("no cues gives no lines rather than one empty one", () => {
    expect(groupIntoLines([], { maxChars: 40, maxGapMs: 400 })).toEqual([]);
  });
});

describe("buildAss in karaoke mode", () => {
  const ass = buildAss(words, undefined, "karaoke");

  test("emits one Dialogue per LINE, not per word", () => {
    expect(ass.split("\n").filter((l) => l.startsWith("Dialogue:"))).toHaveLength(1);
  });

  test("tags every word with its own duration", () => {
    expect(ass).toContain("\\k");
    expect((ass.match(/\\k\d+/gu) ?? [])).toHaveLength(4);
  });

  test("durations are CENTIseconds — a 500ms word is \\k50, not \\k500", () => {
    // The unit slip that would drift the highlight further out with every word.
    expect(ass).toContain("{\\k30}In");
    expect(ass).toContain("{\\k50}June");
  });

  test("the words themselves survive, in order", () => {
    const dialogue = ass.split("\n").find((l) => l.startsWith("Dialogue:")) ?? "";
    const plain = dialogue.replace(/\{[^}]*\}/gu, "");
    expect(plain).toContain("In June nineteen twenty-four");
  });
});

describe("plain mode is untouched", () => {
  test("still one Dialogue per cue, with no karaoke tags", () => {
    const ass = buildAss(words);
    expect(ass.split("\n").filter((l) => l.startsWith("Dialogue:"))).toHaveLength(4);
    expect(ass).not.toContain("\\k");
  });

  test("explicitly asking for plain is the same as the default", () => {
    expect(buildAss(words, undefined, "plain")).toBe(buildAss(words));
  });
});
