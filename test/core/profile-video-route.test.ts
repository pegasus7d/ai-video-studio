import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { chainFor, loadProfile } from "@core/config/load.ts";

// ADR 0027, amended: image-to-video runs from the GGUF weights through sd.cpp. Every
// profile that animates routes that provider first and ships the still without it; the
// mlx provider stays in the registry, routed by none. hybrid-3d puts Blender first (ADR 0033); animated-3d is painted shots (ADR 0043).
describe("image-to-video routing", () => {
  for (const file of new Glob("profiles/*.yaml").scanSync(".")) {
    test(`${file}: video is [none] or [sdcpp/wan2.2-ti2v-5b-q4, none], Blender ahead of it in hybrid-3d`, async () => {
      const chain = chainFor(await loadProfile(file), "video");
      if (file.endsWith("hybrid-3d.yaml")) return expect([...chain]).toEqual(["blender/subject-loop", "sdcpp/wan2.2-ti2v-5b-q4", "none"]);
      if (file.endsWith("animated-3d.yaml")) return expect([...chain]).toEqual(["sdcpp/minimax-h3"]);
      expect([["none"], ["sdcpp/wan2.2-ti2v-5b-q4", "none"]]).toContainEqual([...chain]);
    });
  }

  test("hybrid-3d is hybrid-fast plus the 3D subject, and nothing else", async () => {
    const [a, b] = [await loadProfile("profiles/hybrid-fast.yaml"), await loadProfile("profiles/hybrid-3d.yaml")];
    const { subjects, ...beats } = b.providers["ollama/qwen-beats"]!;
    expect(subjects).toBe(true);
    expect({ ...b, id: a.id, route: { ...b.route, video: a.route["video"]! }, providers: { ...b.providers, "ollama/qwen-beats": beats } }).toEqual(a as never);
  });
});
