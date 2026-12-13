import { describe, expect, test } from "bun:test";
import { shotDesignerSystem } from "@providers/beats/ollama-qwen-beats.ts";

/**
 * run_mxls02zu (Hindi, via the chat): with Hindi lines in front of it qwen wrote all 9 picture
 * prompts in Chinese; the not-English check rescued 7, two fell back to "a single photograph of
 * <topic>", and beats took 114 s instead of 48 s. A non-English run says so up front.
 */
const TOPIC = "tiny ants pushing a giant boulder up a sunny dirt path";

describe("picture prompts are asked for in English", () => {
  test("a Hindi run's instruction says every imagePrompt is in English", () => {
    expect(shotDesignerSystem(false, TOPIC, false, "", true, "hi")).toMatch(/imagePrompt in English/u);
  });

  test("an English run's instruction is unchanged", () => {
    expect(shotDesignerSystem(false, TOPIC, false, "", true, "en")).toBe(shotDesignerSystem(false, TOPIC, false, "", true));
    expect(shotDesignerSystem(false, TOPIC, false, "", true)).not.toMatch(/in English/u);
  });
});
