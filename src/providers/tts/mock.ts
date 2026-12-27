import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { silentWav } from "@shared/wav.ts";
import "@stages/tts/schema.ts";

/** Silent audio of a plausible length. Lets the whole pipeline run in seconds with no model. */
export default defineProvider<"tts", { wordsPerMinute: number; sampleRate: number }>({
  meta: {
    id: "mock/tts", stage: "tts", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.1, version: "1.0.0",
  },
  params: z.strictObject({
    wordsPerMinute: z.number().positive().default(150),
    sampleRate: z.number().int().positive().default(24_000),
  }),
  isAvailable: async () => ({ ok: true }),
  async *run(units, params, ctx) {
    for (const unit of units) {
      const words = unit.input.text.split(/\s+/u).filter((w) => w !== "").length;
      const durationMs = Math.max(200, Math.round((words / params.wordsPerMinute) * 60_000));
      const audioPath = ctx.artifactPath("tts", unit.unitId, unit.inputHash, "wav");
      await mkdir(dirname(audioPath), { recursive: true });
      await writeFile(audioPath, silentWav({ durationMs, sampleRate: params.sampleRate, channels: 1 }));
      yield {
        unitId: unit.unitId, ok: true, paths: [audioPath],
        out: { audioPath, durationMs, sampleRate: params.sampleRate, ...(unit.input.voice === undefined ? {} : { voice: unit.input.voice }) },
      };
    }
  },
});
