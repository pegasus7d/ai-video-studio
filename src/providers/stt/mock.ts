import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import "@stages/stt/schema.ts";

/**
 * Spreads the known words evenly across the known duration. Not transcription — the text
 * is already upstream; what the real provider adds is WHERE each word falls.
 */
export default defineProvider<"stt", Record<never, never>>({
  meta: {
    id: "mock/stt", stage: "stt", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.1, version: "1.0.0",
  },
  params: z.strictObject({}),
  isAvailable: async () => ({ ok: true }),
  async *run(units) {
    for (const unit of units) {
      const tokens = unit.input.text.split(/\s+/u).filter((w) => w !== "");
      // Spread across the REAL clip duration. A fixed per-word guess desynchronises
      // captions from the audio as soon as a real TTS model is in the chain.
      const perWordMs = Math.max(1, Math.floor(unit.input.durationMs / Math.max(1, tokens.length)));
      const words = tokens.map((word, i) => ({
        word,
        startMs: i * perWordMs,
        endMs: i === tokens.length - 1 ? unit.input.durationMs : (i + 1) * perWordMs,
      }));
      yield { unitId: unit.unitId, ok: true, paths: [], out: { words } };
    }
  },
});
