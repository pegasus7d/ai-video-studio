import { describe, expect, test } from "bun:test";
import { splitIntoBeats } from "@stages/beats/split.ts";

const texts = (s: string) => splitIntoBeats(s).map((b) => b.text);

describe("splitIntoBeats", () => {
  test("splits on sentence terminators and keeps the punctuation", () => {
    expect(texts("One fell. Two rose! Three waited?")).toEqual([
      "One fell.", "Two rose!", "Three waited?",
    ]);
  });

  test("numbers beats sequentially from zero", () => {
    expect(splitIntoBeats("A one. A two.").map((b) => b.index)).toEqual([0, 1]);
  });

  test("keeps a trailing fragment that has no terminator", () => {
    expect(texts("It ended. And then")).toEqual(["It ended.", "And then"]);
  });

  test("does not split on common abbreviations — a mid-name cut lands an image change mid-phrase", () => {
    expect(texts("Dr. Mallory climbed on. Mr. Irvine followed.")).toEqual([
      "Dr. Mallory climbed on.", "Mr. Irvine followed.",
    ]);
  });

  test("does not split inside a decimal number", () => {
    expect(texts("It fell 3.5 metres. Then it stopped.")).toEqual([
      "It fell 3.5 metres.", "Then it stopped.",
    ]);
  });

  test("treats an ellipsis as a single break, not three", () => {
    expect(texts("He waited... Nobody came.")).toEqual(["He waited...", "Nobody came."]);
  });

  test("keeps stacked terminators together", () => {
    expect(texts("Really?! Yes.")).toEqual(["Really?!", "Yes."]);
  });

  test("keeps a closing quote with its sentence", () => {
    expect(texts('He said "Stop." Then he left.')).toEqual(['He said "Stop."', "Then he left."]);
  });

  test("collapses newlines and runs of whitespace", () => {
    expect(texts("One.\n\n   Two.\tThree.")).toEqual(["One.", "Two.", "Three."]);
  });

  test("returns nothing for empty or whitespace-only input", () => {
    expect(splitIntoBeats("")).toEqual([]);
    expect(splitIntoBeats("   \n\t ")).toEqual([]);
  });

  test("is deterministic — resume matches units by id, so the split cannot wobble", () => {
    const a = splitIntoBeats("One fell. Two rose!");
    const b = splitIntoBeats("One fell. Two rose!");
    expect(a).toEqual(b);
  });

  test("gives every beat a stable id derived from its position", () => {
    expect(splitIntoBeats("One. Two.").map((b) => b.id)).toEqual(["beat-0000", "beat-0001"]);
  });
});
