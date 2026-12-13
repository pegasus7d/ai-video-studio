import { describe, expect, test } from "bun:test";
import { splitSentences } from "@shared/sentences.ts";
import { splitIntoBeats } from "@stages/beats/split.ts";
import { groupIntoLines } from "@shared/composition/caption-lines.ts";
import { checkImagePrompt } from "@shared/image-prompt-check.ts";
import { removalRanges } from "@shared/clip-words.ts";
import { langCodeFor, ttsText } from "@shared/voices.ts";
import { onScript } from "@shared/narration.ts";

/**
 * Everything on a Hindi run's path that assumed English (ADR 0032). Each was found by
 * reading the run path with Devanagari in mind, before a render could find it slower.
 */
const NARRATION =
  "एक चींटी पहाड़ नहीं हिला सकती। लेकिन एक टीम हिला सकती है। ज़िंदगी मुश्किल होती है। मुश्किलें बड़ी लगती हैं।";

describe("sentences end at the danda", () => {
  test("। ends a Hindi sentence, as . ends an English one", () => {
    expect(splitSentences(NARRATION)).toEqual([
      "एक चींटी पहाड़ नहीं हिला सकती।", "लेकिन एक टीम हिला सकती है।", "ज़िंदगी मुश्किल होती है।", "मुश्किलें बड़ी लगती हैं।",
    ]);
  });

  test("one beat per line of the owner's narration, in order, the text unchanged (ADR 0031's 1:1)", () => {
    const beats = splitIntoBeats(NARRATION);
    expect(beats.map((b) => b.text)).toEqual(splitSentences(NARRATION));
    expect(beats.map((b) => b.index)).toEqual([0, 1, 2, 3]);
  });

  test("a caption line ends at a danda, pause or no pause", () => {
    const cue = (text: string, s: number) => ({ text, startMs: s, endMs: s + 300 });
    const lines = groupIntoLines([cue("हिला", 0), cue("सकती।", 300), cue("लेकिन", 600), cue("एक", 900)], { maxWords: 6 });
    expect(lines.map((l) => l.words.map((w) => w.text).join(" "))).toEqual(["हिला सकती।", "लेकिन एक"]);
  });
});

describe("pictures stay English prompts", () => {
  test("an image prompt in Devanagari is rejected, so the line is asked again", () => {
    expect(checkImagePrompt("एक छोटी चींटी एक बड़े पत्थर को धक्का देती है", "एक चींटी पहाड़ नहीं हिला सकती।"))
      .toMatch(/English/u);
  });

  test("an English prompt for a Hindi line passes", () => {
    expect(checkImagePrompt("a tiny ant pushing a huge boulder up a sunny dirt path, macro close-up", "एक चींटी पहाड़ नहीं हिला सकती।"))
      .toBeUndefined();
  });
});

describe("the voice speaks Hindi by Hindi rules", () => {
  test("the language code is the voice's first letter", () => {
    expect(langCodeFor("hf_alpha")).toBe("h");
    expect(langCodeFor("hm_omega")).toBe("h");
    expect(langCodeFor("af_heart")).toBe("a");
    expect(langCodeFor("bm_george")).toBe("b");
  });

  test("a voice name Kokoro does not prefix falls back to American English", () => {
    expect(langCodeFor("custom")).toBe("a");
    expect(langCodeFor("")).toBe("a");
  });

  test("non-English text goes to the G2P one sentence per line, so a long beat is not truncated", () => {
    expect(ttsText("एक चींटी। एक टीम।", "h")).toBe("एक चींटी।\nएक टीम।");
  });

  test("English text is sent exactly as before", () => {
    expect(ttsText("One ant. One team.", "a")).toBe("One ant. One team.");
  });
});

describe("captions say the owner's words at whisper's times", () => {
  const w = (word: string, startMs: number, endMs: number) => ({ word, startMs, endMs });

  test("same count: whisper's spelling is replaced, its timings kept", () => {
    expect(onScript("एक चींटी पहाड़", [w("एक", 0, 200), w("चिंटी", 200, 600), w("पहार", 600, 1000)]))
      .toEqual([w("एक", 0, 200), w("चींटी", 200, 600), w("पहाड़", 600, 1000)]);
  });

  test("a different count: the script's words spread over whisper's span by length", () => {
    const out = onScript("एक चींटी", [w("ए", 100, 200), w("क", 200, 300), w("चीं", 300, 600), w("टी", 600, 1000)]);
    expect(out.map((x) => x.word)).toEqual(["एक", "चींटी"]);
    expect(out[0]?.startMs).toBe(100);
    expect(out.at(-1)?.endMs).toBe(1000);
    expect(out[0]!.endMs).toBe(out[1]!.startMs);
    expect(out[0]!.endMs - out[0]!.startMs).toBeLessThan(out[1]!.endMs - out[1]!.startMs);
  });

  test("no timings at all: nothing to place", () => {
    expect(onScript("एक चींटी", [])).toEqual([]);
  });
});

describe("cut_words reads Hindi words whole", () => {
  test("a quoted Hindi phrase matches only itself — vowel signs are part of the word", () => {
    const words = [{ word: "हिला", startMs: 0, endMs: 300 }, { word: "हल", startMs: 300, endMs: 600 }];
    expect(removalRanges(words, "हल")).toEqual({ ok: true, ranges: [[300, 600]] });
  });
});
