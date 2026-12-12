import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import "@stages/transcribe/schema.ts";

/** Words nobody said, evenly spread: what CI cuts on without a model. */
const SCRIPT = ["So", "um,", "this", "is", "the", "clip."];

export default defineProvider<"transcribe", Record<never, never>>({
  meta: {
    id: "mock/transcribe", stage: "transcribe", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.1, version: "1.0.0",
  },
  params: z.strictObject({}),
  isAvailable: async () => ({ ok: true }),

  // run() takes the WHOLE batch and yields PER UNIT (ADR 0004). Yielding as each unit
  // finishes is what makes a kill -9 cost one unit instead of the batch — keep this
  // shape, and do the work inside the loop.
  async *run(units) {
    for (const unit of units) {
      // A pause after "um" too, so `cut_words` has a filler and a silence to find in CI.
      const step = Math.max(2, Math.floor(unit.input.durationMs / (SCRIPT.length + 2)));
      const words = SCRIPT.map((word, i) => {
        const startMs = (i + (i >= 2 ? 2 : 0)) * step;
        return { word, startMs, endMs: startMs + Math.max(1, Math.floor(step * 0.8)) };
      });
      yield { unitId: unit.unitId, ok: true, paths: [], out: { words } };
    }
  },
});
