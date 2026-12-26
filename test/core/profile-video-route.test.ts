import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { chainFor, loadProfile } from "@core/config/load.ts";

// ADR 0027, amended: image-to-video runs from the GGUF weights through sd.cpp. Every
// profile that animates routes that provider first and ships the still without it; the
// mlx provider stays in the registry, routed by none. hybrid-3d puts Blender first (ADR 0033), then the repaint (ADR 0039).
describe("image-to-video routing", () => {
  for (const file of new Glob("profiles/*.yaml").scanSync(".")) {
    test(`${file}: video is [none] or [sdcpp/wan2.2-ti2v-5b-q4, none], Blender and the repaint ahead of it in hybrid-3d`, async () => {
      const chain = chainFor(await loadProfile(file), "video");
      if (file.endsWith("hybrid-3d.yaml")) return expect([...chain]).toEqual(["blender/subject-loop", "sdcpp/wan2.1-vace-1.3b-repaint", "sdcpp/wan2.2-ti2v-5b-q4", "none"]);
      expect([["none"], ["sdcpp/wan2.2-ti2v-5b-q4", "none"]]).toContainEqual([...chain]);
    });
  }

  test("hybrid-3d is hybrid-fast plus the 3D subject, and nothing else", async () => {
    const [a, b] = [await loadProfile("profiles/hybrid-fast.yaml"), await loadProfile("profiles/hybrid-3d.yaml")];
    const { subjects, repaint, ...beats } = b.providers["ollama/qwen-beats"]!;
    expect([subjects, repaint]).toEqual([true, 0]); // the repaint is a flag, off until asked for (ADR 0039)
    expect({ ...b, id: a.id, route: { ...b.route, video: a.route["video"]! }, providers: { ...b.providers, "ollama/qwen-beats": beats } }).toEqual(a as never);
  });
});
