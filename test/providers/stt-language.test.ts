import { describe, expect, test } from "bun:test";
import stt from "@providers/stt/mlx-whisper.ts";
import { looksTransliterated } from "@shared/captions.ts";

/**
 * whisper-small is multilingual and detects the language PER CLIP. On a short or
 * unclear one it guesses, and a run of English narration came back with
 * "more隐蔽的威胁，在故事中逐步显现。" burned into the captions.
 *
 * Pinning the language removes the guess. The detector is the belt to that braces:
 * if a caption still comes back in another script, the run should say so rather than
 * render it.
 */
describe("language is pinned", () => {
  test("defaults to empty, meaning 'take the run's language'", () => {
    expect(stt.params.parse({}).language).toBe("");
  });

  test("can be set for a narration that is not English", () => {
    expect(stt.params.parse({ language: "fr" }).language).toBe("fr");
  });

  test("rejects something that is not a language code", () => {
    expect(() => stt.params.parse({ language: "English" })).toThrow();
  });
});

describe("looksTransliterated", () => {
  test("catches the exact string that reached the video", () => {
    expect(looksTransliterated("more隐蔽的威胁，在故事中逐步显现。")).toBe(true);
  });

  test("catches Cyrillic and Korean too, not just Chinese", () => {
    expect(looksTransliterated("привет")).toBe(true);
    expect(looksTransliterated("안녕하세요")).toBe(true);
  });

  test("passes ordinary English", () => {
    expect(looksTransliterated("a figure in a hoodie running")).toBe(false);
  });

  test("passes accented Latin, which is legitimate in English narration", () => {
    // "café", "naïve", an em dash and curly quotes must not trip it.
    expect(looksTransliterated("a café — naïve, it's said")).toBe(false);
  });

  test("passes an empty string rather than treating absence as corruption", () => {
    expect(looksTransliterated("")).toBe(false);
  });
});

describe("the run's language wins over the provider default", () => {
  test("an empty provider setting means 'use the run's'", () => {
    // Default "" rather than "en": a provider that hardcodes en would silently
    // override a French run, which is the drift this whole change exists to stop.
    expect(stt.params.parse({}).language).toBe("");
  });

  test("an explicit provider setting still overrides the run", () => {
    expect(stt.params.parse({ language: "ja" }).language).toBe("ja");
  });
});
