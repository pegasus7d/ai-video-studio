import { describe, expect, test } from "bun:test";
import { checkImagePrompt } from "@shared/image-prompt-check.ts";

/**
 * Quality plan 2, section A: a description is ONE photograph. FLUX.2 has no negative
 * prompt, so a collage cannot be prevented at the image stage — it has to be kept out
 * of the prompt. Each rejected prompt below is generic, or the real one from the run.
 */
const line = "The style depends on what it is made of;";

describe("checkImagePrompt", () => {
  test("one photograph passes", () => {
    expect(checkImagePrompt("steam rising from a crater at dusk", line)).toBeUndefined();
  });

  test.each([
    "two types of flow side by side: a thin one and a thick one",
    "a split screen of a harbour at noon and midnight",
    "a close-up of a river and then a close-up of a lake",
    "a street at dawn, then the same street at night",
    "a field in spring followed by the field in winter",
    "a before and after view of a forest",
    "a lion vs a tiger on a plain",
    "a lion versus a tiger on a plain",
    "a bridge compared with a tunnel under a city",
    "a comparison of two boats on a lake",
    "a collage of old photographs on a table",
    "a montage of busy city streets",
    "a diptych of a mountain at dusk",
    "a triptych of a coastline in fog",
    "a sequence of waves breaking on a shore",
    "a series of lanterns hanging in a market",
    "three stages of a growing plant on a windowsill",
    "both versions of the old house in the rain",
    "on the left a desert, on the right a glacier",
    "rain falling on a roof while a candle burns inside",
    "a cross-section of the ground below a mountain",
    "a cutaway of an engine on a workbench",
    "a diagram of a heart on a white page",
    "an infographic about the ocean floor",
  ])("rejects %p", (prompt) => {
    expect(checkImagePrompt(prompt, line)).toBeString();
  });

  test("a description equal to its line is rejected as an echo", () => {
    expect(checkImagePrompt(line, line)).toMatch(/narration/u);
  });

  test("empty and under four words are rejected", () => {
    expect(checkImagePrompt("", line)).toBeString();
    expect(checkImagePrompt("a dark cave", line)).toBeString();
  });

  test("the reason says what was wrong, so the repair call can be told", () => {
    expect(checkImagePrompt("a harbour and a lake side by side", line)).toContain("side by side");
  });
});
