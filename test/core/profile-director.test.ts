import { describe, expect, test } from "bun:test";
import { Profile } from "@core/config/profile.schema.ts";

/**
 * The director's model is profile config, not a line in a hashed pack (plan 07 §4.5,
 * E4): swapping qwen for another model later must be a profile line and a measured
 * row, not an edit to `agents/editor/AGENT.md`. The string form still parses.
 */
const profile = (director: unknown) =>
  Profile.parse({ id: "t", route: { script: ["fixture"] }, director });

describe("profile.director", () => {
  test("the string form still parses, as the pack with no model override", () => {
    expect(profile("editor").director).toEqual({ pack: "editor" });
  });
  test("{ pack, model } names the model beside the pack", () => {
    expect(profile({ pack: "editor", model: "qwen2.5:7b-instruct" }).director)
      .toEqual({ pack: "editor", model: "qwen2.5:7b-instruct" });
  });
  test("a model without a pack is refused", () => {
    expect(() => profile({ model: "qwen2.5:7b-instruct" })).toThrow();
  });
});
