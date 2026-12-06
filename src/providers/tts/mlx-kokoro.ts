import { access } from "node:fs/promises";
import { voiceFor, voiceWarning } from "@shared/voices.ts";
import { resolve } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { streamJsonl } from "@core/sidecar.ts";
import "@stages/tts/schema.ts";

/**
 * Kokoro-82M via the MLX sidecar. One spawn for the whole batch (ADR 0002): the model
 * loads once and every unit streams back from the same process, so a crash costs one
 * unit rather than the batch.
 */
const PYTHON = process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");
const SCRIPT = resolve("sidecars/mlx_tts.py");

export default defineProvider<"tts", { voice: string; speed: number; model: string }>({
  meta: {
    id: "mlx/kokoro", stage: "tts", backend: "mlx",
    // 82M params at fp16 plus activations. Small enough to sit alongside light work,
    // which is why heavy is false — the Governor only serialises the big models.
    ramGB: 0.6, heavy: false, costPerUnit: 0, quality: 0.75, version: "1.0.0",
  },
  params: z.strictObject({
    /** Empty means "pick one that speaks the run's language" — see shared/voices.ts. */
    voice: z.string().default(""),
    speed: z.number().positive().default(1.0),
    model: z.string().default("prince-canuma/Kokoro-82M"),
  }),
  weights: (params) => [params.model],
  async isAvailable() {
    try {
      await access(PYTHON);
      await access(SCRIPT);
      return { ok: true };
    } catch {
      return { ok: false, reason: `sidecar venv missing — run \`bun run sidecar:install\`` };
    }
  },
  async *run(units, params, ctx) {
    if (units.length === 0) return;

    // Say it before forty minutes of narration in the wrong accent, not after.

    const warning = voiceWarning(ctx.request.language, params.voice);

    if (warning !== "") ctx.report("-", warning);


    const jobs = units.map((unit) => ({
      unitId: unit.unitId,
      text: unit.input.text,
      outPath: ctx.artifactPath("tts", unit.unitId, unit.inputHash, "wav"),
      voice: voiceFor(ctx.request.language, params.voice),
      speed: params.speed,
    }));

    const events = streamJsonl(PYTHON, ["-I", SCRIPT], jobs, {
      env: { AVS_TTS_MODEL: params.model, AVS_TTS_VOICE: voiceFor(ctx.request.language, params.voice) },
      signal: ctx.signal,
      onLog: (line) => ctx.report("tts", line),
    });

    for await (const event of events) {
      if (event.type === "fatal") throw new Error(`mlx/kokoro failed to load: ${event.error}`);
      if (event.type !== "result") continue;

      if (!event.ok) {
        yield { unitId: event.unitId, ok: false, error: event.error };
        continue;
      }
      const audioPath = String(event["audioPath"]);
      yield {
        unitId: event.unitId, ok: true, paths: [audioPath],
        out: {
          audioPath,
          durationMs: Number(event["audioDurationMs"]),
          sampleRate: Number(event["sampleRate"]),
        },
      };
    }
  },
});
