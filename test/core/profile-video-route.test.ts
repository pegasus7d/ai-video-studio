import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { chainFor, loadProfile } from "@core/config/load.ts";

// ADR 0027, amended: image-to-video runs from the GGUF weights through sd.cpp. Every
// profile that animates routes that provider first and ships the still without it; the
// mlx provider stays in the registry, routed by none. animated-3d is painted shots (ADR 0043).
describe("image-to-video routing", () => {
  for (const file of new Glob("profiles/*.yaml").scanSync(".")) {
    test(`${file}: video is [none] or [sdcpp/wan2.2-ti2v-5b-q4, none], or painted shots in animated-3d`, async () => {
      const chain = chainFor(await loadProfile(file), "video");
      if (file.endsWith("animated-3d.yaml")) return expect([...chain]).toEqual(["sdcpp/minimax-h3"]);
      expect([["none"], ["sdcpp/wan2.2-ti2v-5b-q4", "none"]]).toContainEqual([...chain]);
    });
  }

});
