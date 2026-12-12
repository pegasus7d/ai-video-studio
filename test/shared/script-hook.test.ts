import { describe, expect, test } from "bun:test";
import { sectionPrompt } from "@shared/script-prompts.ts";
import { shotDesignerSystem } from "@providers/beats/ollama-qwen-beats.ts";

/**
 * Quality plan 2, F2: the volcano film opened on a dark cave under "Magma forms beneath
 * the Earth's surface...", and its one strongly moving picture arrived at 8.8 s. A Short
 * has about two seconds to hold someone.
 */
const HOOK = "Open with one striking, concrete fact in 12 words or fewer.";
const prompt = (index: number) => sectionPrompt({
  title: "T", kind: "short video", index, words: 40, grounding: "",
  sections: [{ heading: "A", covers: ["a"] }, { heading: "B", covers: ["b"] }],
  written: index === 0 ? [] : ["First section."],
});

describe("the hook", () => {
  test("the opening section is asked for one striking fact first", () => {
    expect(prompt(0)).toContain(HOOK);
  });

  test("later sections are not", () => {
    expect(prompt(1)).not.toContain(HOOK);
  });

  test("the first line's picture is the subject at its most dramatic visible moment", () => {
    expect(shotDesignerSystem(true, "s")).toContain("The first line's picture shows the subject at its most dramatic visible moment.");
  });
});
