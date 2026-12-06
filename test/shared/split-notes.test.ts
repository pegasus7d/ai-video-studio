import { describe, expect, test } from "bun:test";
import { splitNotes } from "@shared/split-notes.ts";

/**
 * A topic and the notes that ground it, from one message.
 *
 * Generating from the chat sent a topic and nothing else, so a local model wrote
 * history from memory — the failure docs/experiments.md records as the product
 * risk, not a bug ("Hillary and Norgay at the South Col" in 1924). Pasting notes
 * under the request is how a person would naturally supply them.
 */
describe("splitNotes", () => {
  test("a plain request has no notes", () => {
    expect(splitNotes("make a video about the Blitz")).toEqual({
      text: "make a video about the Blitz",
    });
  });

  test("bullet points under a blank line are notes", () => {
    const { text, sources } = splitNotes(
      "make a video about Everest 1924\n\n- Mallory was 37\n- Irvine was 22",
    );
    expect(text).toBe("make a video about Everest 1924");
    expect(sources).toBe("- Mallory was 37\n- Irvine was 22");
  });

  test("works with asterisk bullets too", () => {
    expect(splitNotes("about X\n\n* one\n* two").sources).toBe("* one\n* two");
  });

  test("a prose second paragraph is NOT notes — it is part of the request", () => {
    // Splitting on any blank line would silently swallow half of what was asked.
    expect(splitNotes("make a video about X\n\nmake it feel urgent").sources).toBeUndefined();
  });

  test("keeps every note line, not just the first", () => {
    const { sources } = splitNotes("about X\n\n- a\n- b\n- c\n- d");
    expect(sources?.split("\n")).toHaveLength(4);
  });

  test("tolerates indented bullets, because pasted notes are rarely tidy", () => {
    expect(splitNotes("about X\n\n  - a\n  - b").sources).toContain("- a");
  });

  test("an empty line at the end changes nothing", () => {
    expect(splitNotes("about X\n\n- a\n").sources).toBe("- a");
  });
});
