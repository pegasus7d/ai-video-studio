import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import "@stages/finish/schema.ts";

/** The clip it was given with one line added, so a test can read which passes a clip went through (ADR 0049). No model. */
export default defineProvider<"finish", { scale: number }>({
  meta: {
    id: "mock/finish", stage: "finish", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.1, version: "1.0.0",
  },
  params: z.strictObject({ scale: z.number().int().min(1).max(4).default(2) }),
  isAvailable: async () => ({ ok: true }),

  async *run(units, params, ctx) {
    for (const unit of units) {
      const clipPath = ctx.artifactPath("finish", unit.unitId, unit.inputHash, "mp4");
      await mkdir(dirname(clipPath), { recursive: true });
      await writeFile(clipPath, `${await readFile(unit.input.clipPath, "utf8")}finished x${params.scale} as ${unit.unitId}\n`);
      const { width, height } = ctx.request.canvas;
      yield { unitId: unit.unitId, ok: true, paths: [clipPath], out: { clipPath, width: width * params.scale, height: height * params.scale, done: ["look"] } };
    }
  },
});
