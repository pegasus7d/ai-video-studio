import { describe, expect, test } from "bun:test";
import { voiceFor } from "@shared/voices.ts";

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
