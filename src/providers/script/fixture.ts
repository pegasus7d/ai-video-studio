import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import "@stages/script/schema.ts";

/** Phase 0 has no LLM: the script is read from disk so the rest of the pipeline is real. */
export default defineProvider<"script", { fixtureDir: string }>({
  meta: {
    id: "fixture", stage: "script", backend: "fixture",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.5, version: "1.0.0",
  },
  params: z.strictObject({ fixtureDir: z.string().min(1).default("fixtures/demo") }),
  isAvailable: async () => ({ ok: true }),
  async *run(units, params) {
    for (const unit of units) {
      try {
        const body = await readFile(join(params.fixtureDir, "script.txt"), "utf8");
        yield { unitId: unit.unitId, ok: true, paths: [], out: { title: unit.input.topic, body: body.trim() } };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: `fixture script unreadable: ${String(err)}` };
      }
    }
  },
});
