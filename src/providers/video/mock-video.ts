import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import "@stages/video/schema.ts";

/** A clip that is its own prompt in a file: no model, so a graph with clips in it runs in CI and in the mock demo (ADR 0049). A shot painted from references has its frames, as H3's have: compose takes its length from them. */
export default defineProvider<"video", Record<never, never>>({
  meta: {
    id: "mock/video", stage: "video", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.1, version: "1.1.0",
  },
  params: z.strictObject({}),
  isAvailable: async () => ({ ok: true }),

  async *run(units, _params, ctx) {
    for (const unit of units) {
      const clipPath = ctx.artifactPath("video", unit.unitId, unit.inputHash, "mp4");
      await mkdir(dirname(clipPath), { recursive: true });
      await writeFile(clipPath, `mock clip: ${unit.input.prompt}\n`);
      yield { unitId: unit.unitId, ok: true, paths: [clipPath], out: { clipPath, durationMs: unit.input.durationMs, ...(unit.input.refs === undefined ? {} : { frames: Math.round(unit.input.durationMs * 24 / 1000) }) } };
    }
  },
});
