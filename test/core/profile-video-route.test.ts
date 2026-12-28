import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { chainFor, loadProfile } from "@core/config/load.ts";

// ADR 0050: H3 is the only animator. It paints a series' shots, so the 3d profiles route it; every other film is stills.
describe("video routing", () => {
  for (const file of new Glob("profiles/*.yaml").scanSync(".")) {
    test(`${file}: painted shots in the 3d profiles, stills everywhere else, and no promise to animate them`, async () => {
      const profile = await loadProfile(file);
      const video = [...chainFor(profile, "video")];
      if (file.endsWith("/episode.yaml")) return expect(video).toEqual(["sdcpp/minimax-h3"]); // ADR 0056: a scene's TALK and ACT shots
      if (file.endsWith("/mock-episode.yaml")) return expect(video).toEqual(["mock/video"]);
      if (/(?:animated|dialogue)-3d\.yaml$/u.test(file)) return expect(video).toEqual(["sdcpp/minimax-h3"]);
      expect(video).toEqual(["none"]);
      expect([...chainFor(profile, "motion")].filter((id) => id !== "none")).toEqual([]);
    });
  }
});
