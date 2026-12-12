import { describe, expect, test } from "bun:test";
import { loadProfile } from "@core/config/load.ts";
import { applyEra } from "@cli/apply-era.ts";

// The general profiles drew every topic as rain-slick New York at night: a style left
// over from the Spider-Man fixture, which also blocked the brief's era.
describe("general profiles take the topic's era, not a fixed look", () => {
  for (const id of ["hybrid", "hybrid-fast", "vertical"]) {
    test(`${id}: an era leads the image style`, async () => {
      const profile = await loadProfile(`profiles/${id}.yaml`);
      expect(applyEra(profile, "ancient Rome")).toBeDefined();
      const style = String((profile.providers["ollama/qwen-beats"] as { style: string }).style);
      expect(style).toContain("ancient Rome");
      expect(style).not.toContain("New York");
    });
  }
});
