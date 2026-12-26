import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { loadProfile } from "@core/config/load.ts";
import { providersFor } from "@core/registry.ts";

/** ADR 0037: the hybrid profiles draw with FLUX.2 klein and do not look at clips; the rest are as ADR 0036 left them. */
const FAST = ["hybrid.yaml", "hybrid-fast.yaml", "hybrid-3d.yaml"];

describe("the default stills model, and who looks at what", () => {
  for (const file of readdirSync("profiles").filter((f) => f.endsWith(".yaml"))) {
    test(file, async () => {
      const p = await loadProfile(`profiles/${file}`);
      expect(p.route["image"] ?? []).not.toContain("mlx/flux2-klein");
      if (!(p.route["image"] ?? []).includes("hybrid/photo-or-generate")) return;
      const fast = FAST.includes(file);
      // The stills judge stays on everywhere.
      expect(p.providers["hybrid/photo-or-generate"]).toMatchObject({
        generateProvider: fast ? "mlx/flux2-klein" : "mlx/z-image-turbo", judgeProvider: "ollama/qwen3-vl" });
      expect(p.route["judge"]).toEqual(fast ? ["none"] : ["ollama/qwen3-vl", "none"]);
    });
  }
  test("FLUX draws at two thirds of the canvas in the fast ones: 75 s a still, against ~180 at full size", async () => {
    const flux = async (id: string) => (await loadProfile(`profiles/${id}.yaml`)).providers["mlx/flux2-klein"];
    expect(await flux("hybrid-fast")).toEqual({ steps: 4, genScale: 0.67 });
    expect(await flux("hybrid-3d")).toEqual({ steps: 4, genScale: 0.67 });
    expect(await flux("hybrid")).toEqual({ steps: 4 });
  });
  test("both stills models stay registered", () => {
    const ids = providersFor("image").map((p) => p.meta.id);
    expect(ids).toContain("mlx/flux2-klein");
    expect(ids).toContain("mlx/z-image-turbo");
  });
});
