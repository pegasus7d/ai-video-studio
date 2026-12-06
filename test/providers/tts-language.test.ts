import { describe, expect, test } from "bun:test";
import { languageInstruction, spokenLanguages, voiceFor, voiceWarning } from "@shared/voices.ts";

/**
 * Kokoro's voices are language-specific and the code is in the NAME: "af_heart" is
 * American female, "bf_emma" British female, "ff_siwis" French. Setting a run to
 * French and leaving the voice at af_heart gives French text read by an American
 * English voice — which is not a crash, just a bad video, so nothing would catch it.
 */
describe("voiceFor", () => {
  test("English keeps the established default", () => {
    expect(voiceFor("en", "")).toBe("af_heart");
  });

  test("another language picks a voice that speaks it", () => {
    expect(voiceFor("fr", "")).toStartWith("f");
    expect(voiceFor("ja", "")).toStartWith("j");
  });

  test("an explicit voice always wins — the operator knows best", () => {
    expect(voiceFor("fr", "am_michael")).toBe("am_michael");
  });

  test("an unsupported language falls back to English rather than failing a render", () => {
    // Better a usable video in the wrong accent than forty minutes wasted on a throw.
    expect(voiceFor("xx", "")).toBe("af_heart");
  });
});

describe("languages Kokoro cannot speak", () => {
  test("Bengali is not among them — the model ships no bn voice", () => {
    // Kokoro's voice prefixes are a b e f h i j p z. Checked against the files on
    // disk, not assumed.
    expect(spokenLanguages()).not.toContain("bn");
  });

  test("but the pipeline still knows the name, so a script can be written in it", () => {
    expect(languageInstruction("bn")).toContain("Bengali");
  });

  test("asking for it is reported, not silently swapped for English", () => {
    // A silent fallback gives Bengali text read in an American accent: not a crash,
    // just a ruined video, discovered only by watching all of it.
    expect(voiceWarning("bn", "")).toContain("bn");
    expect(voiceWarning("bn", "")).toContain("af_heart");
  });

  test("a language Kokoro does speak warns about nothing", () => {
    expect(voiceWarning("fr", "")).toBe("");
  });

  test("an explicit voice silences the warning — that is a deliberate choice", () => {
    expect(voiceWarning("bn", "hf_alpha")).toBe("");
  });
});
