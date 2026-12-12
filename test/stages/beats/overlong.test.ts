import { describe, expect, test } from "bun:test";
import { beatWordLimit, splitIntoBeats, SPOKEN_WORDS_PER_SECOND } from "@stages/beats/split.ts";
import { THRESHOLDS } from "@shared/film-check/rules.ts";

/**
 * A beat is one image, so a long sentence held one image for as long as it took to
 * say. The Romans run (run_mxk99ypo) asked for three images; its third sentence was
 * 33 words, kokoro spoke it in 14.5 s, and the film shipped with a P0 shot_overlong.
 * The sky run's last line was 24 words: 10.6 s of speech plus the 2 s tail, 12.6 s.
 */
const words = (s: string) => s.split(/\s+/u).filter((w) => w !== "").length;

const ROMANS =
  "The Romans designed aqueducts to bring fresh water from distant sources into their cities, " +
  "ensuring a steady supply for the growing urban population. " +
  "Water was carried through channels and tunnels, often over vast distances. " +
  "Using precision engineering, they built arches and supports to maintain a gentle downward slope, " +
  "allowing gravity to move the water steadily across valleys and hills for many miles without pumps.";

describe("no beat is longer than a shot may be", () => {
  test("the limit is the film check's own, at the rate kokoro was measured speaking", () => {
    // Measured on run_mxk99ypo / run_mxkait9n: 23 words 9.5 s, 33 words 14.5 s, 24 words 10.6 s.
    expect(SPOKEN_WORDS_PER_SECOND).toBeCloseTo(2.3, 1);
    expect(beatWordLimit(false) / SPOKEN_WORDS_PER_SECOND * 1000).toBeLessThanOrEqual(THRESHOLDS.shots.maxShotMs);
    // The last shot also holds the 2 s tail.
    expect(beatWordLimit(true) / SPOKEN_WORDS_PER_SECOND * 1000 + 2000).toBeLessThanOrEqual(THRESHOLDS.shots.maxShotMs);
  });

  test("a long sentence gets two images, and every word is still said once, in order", () => {
    const beats = splitIntoBeats(ROMANS, { beats: 3 });
    expect(beats.length).toBeGreaterThan(3);
    beats.forEach((b, i) => expect(words(b.text)).toBeLessThanOrEqual(beatWordLimit(i === beats.length - 1)));
    expect(beats.map((b) => b.text).join(" ")).toBe(ROMANS);
    expect(beats.map((b) => b.index)).toEqual(beats.map((_, i) => i));
  });

  test("it splits at a clause, not mid-phrase, when the sentence has one", () => {
    const last = "During sunrise and sunset, sunlight travels through thicker layers of the atmosphere, " +
      "scattering the blue away and leaving the reds and oranges we see.";
    const beats = splitIntoBeats(last);
    expect(beats.length).toBe(2);
    expect(beats[0]!.text.endsWith(",")).toBe(true);
  });

  test("with no clause to cut at, it cuts before the joining word nearest the middle", () => {
    // run_mxkuetws: cut at the middle word, it said "...when rocks melt due" | "to heat and...".
    const s = "Magma forms beneath the Earth's surface when rocks melt due to heat and pressure from tectonic activities or mantle plumes.";
    expect(splitIntoBeats(s).map((b) => b.text)).toEqual([
      "Magma forms beneath the Earth's surface",
      "when rocks melt due to heat and pressure from tectonic activities or mantle plumes.",
    ]);
  });

  test("short sentences are left exactly as they were", () => {
    const s = "The rocket's engines ignite. Fuel flows through the chamber at high pressure.";
    expect(splitIntoBeats(s).map((b) => b.text)).toEqual([
      "The rocket's engines ignite.", "Fuel flows through the chamber at high pressure.",
    ]);
  });
});
