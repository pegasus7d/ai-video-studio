import { describe, expect, test } from "bun:test";
import { loadPack } from "@core/agent-pack.ts";
import beats from "@providers/beats/ollama-qwen-beats.ts";
import script from "@providers/script/ollama-qwen.ts";

/** The inference audit, B4: the pack a person reviews said 0.2 while the run used 0.8 and 0.6. */
describe("the pack's temperature is the one the run uses", () => {
  test("script takes the narrator's", () => {
    expect(script.params.parse({}).temperature).toBe(loadPack("agents", "narrator").model.temperature);
  });
  test("beats takes the shot designer's", () => {
    expect(beats.params.parse({}).temperature).toBe(loadPack("agents", "shot-designer").model.temperature);
  });
});
