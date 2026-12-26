import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { loadProfile } from "@core/config/load.ts";
import { providersFor } from "@core/registry.ts";

/** ADR 0036: Z-Image Turbo draws every generated still, and the picture judge looks at each. */
describe("the default stills model", () => {
  for (const file of readdirSync("profiles").filter((f) => f.endsWith(".yaml"))) {
    test(file, async () => {
      const p = await loadProfile(`profiles/${file}`);
      expect(p.route["image"] ?? []).not.toContain("mlx/flux2-klein");
      const router = p.providers["hybrid/photo-or-generate"] as { generateProvider?: string; judgeProvider?: string } | undefined;
      if (!(p.route["image"] ?? []).includes("hybrid/photo-or-generate")) return;
      expect(router).toMatchObject({ generateProvider: "mlx/z-image-turbo", judgeProvider: "ollama/qwen3-vl" });
      expect(p.route["judge"]).toEqual(["ollama/qwen3-vl", "none"]);
    });
  }
  test("FLUX.2 klein stays available", () => {
    expect(providersFor("image").map((p) => p.meta.id)).toContain("mlx/flux2-klein");
  });
});
