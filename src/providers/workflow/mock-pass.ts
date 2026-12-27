import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname } from "node:path";
import { z } from "zod";
import { FIELD } from "@core/medium.ts";
import { defineProvider } from "@core/provider.ts";
import "@stages/workflow/schema.ts";

/** A pass with no model (ADR 0049): the file it was given, again, and for a mock clip a line saying it went through here. */
export default defineProvider<"workflow", { medium: "picture" | "clip" | "sound" }>({
  meta: {
    id: "mock/pass", stage: "workflow", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.1, version: "1.0.0",
  },
  params: z.strictObject({ medium: z.enum(["picture", "clip", "sound"]).default("clip") }),
  isAvailable: async () => ({ ok: true }),
  passes: (params) => params.medium,

  async *run(units, params, ctx) {
    for (const unit of units) {
      const { file, medium } = unit.input;
      if (medium !== params.medium) { yield { unitId: unit.unitId, ok: false, error: `this pass works on a ${params.medium}, and was given a ${medium}` }; continue; }
      const out = ctx.artifactPath("workflow", unit.unitId, unit.inputHash, extname(file).slice(1) || "bin");
      await mkdir(dirname(out), { recursive: true });
      // A mock clip is words in a file (`mock/video`); anything else is copied as it is.
      if (medium === "clip" && extname(file) === ".mp4") await writeFile(out, `${await readFile(file, "utf8").catch(() => "")}passed as ${unit.unitId}\n`);
      else await copyFile(file, out);
      yield { unitId: unit.unitId, ok: true, paths: [out], out: { [FIELD[medium]]: out } };
    }
  },
});
