import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { splitIntoBeats } from "@stages/beats/split.ts";
import "@stages/beats/schema.ts";

/** Sentence split. An LLM beats provider arrives in Phase 2 (06-build-order). */
export default defineProvider<"beats", Record<never, never>>({
  meta: {
    id: "naive", stage: "beats", backend: "fixture",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.4, version: "1.0.0",
  },
  params: z.strictObject({}),
  isAvailable: async () => ({ ok: true }),
  async *run(units) {
    for (const unit of units) {
      const beats = splitIntoBeats(unit.input.body);
      const beat = beats[0];
      if (beat === undefined) {
        yield { unitId: unit.unitId, ok: false, error: "no sentences in body" };
        continue;
      }
      yield { unitId: unit.unitId, ok: true, paths: [], out: { index: beat.index, text: beat.text } };
    }
  },
});
