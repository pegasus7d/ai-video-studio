import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { streamJsonl } from "@core/sidecar.ts";
import "@stages/stt/schema.ts";

/**
 * Word-level alignment via Whisper on MLX. The text is already known — TTS spoke it —
 * so what this adds is WHERE each word lands. That is what lets caption cues sit on
 * syllables instead of on an average, and what image pacing keys off later.
 */
const PYTHON = process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");
const SCRIPT = resolve("sidecars/mlx_stt.py");

export default defineProvider<"stt", { model: string; language: string }>({
  meta: {
    id: "mlx/whisper-small", stage: "stt", backend: "mlx",
    ramGB: 1.2, heavy: false, costPerUnit: 0, quality: 0.8, version: "1.1.0",
    // 1.1.0: language is pinned, so captions differ — earlier ones may hold the
    // Chinese Whisper hallucinated and must not be reused.
  },
  params: z.strictObject({
    model: z.string().default("mlx-community/whisper-small-mlx"),
    /**
     * Pinned, not detected. whisper-small picks a language PER CLIP, so a short or
     * unclear one gets a guess — one clip of English narration came back as Chinese
     * and was burned into the captions. An ISO 639-1 code; two letters, so "English"
     * is rejected rather than silently ignored.
     */
    language: z.string().regex(/^([a-z]{2})?$/u, "an ISO 639-1 code, e.g. en").default(""),
  }),
  weights: (params) => [params.model],
  async isAvailable() {
    try {
      await access(PYTHON);
      await access(SCRIPT);
      return { ok: true };
    } catch {
      return { ok: false, reason: "sidecar venv missing — run `bun run sidecar:install`" };
    }
  },
  async *run(units, params, ctx) {
    if (units.length === 0) return;

    const jobs = units.map((unit) => ({
      unitId: unit.unitId,
      audioPath: unit.input.audioPath,
      text: unit.input.text,
      // Empty means "whatever the run is in". Hardcoding en here would silently
      // override a French run — the drift that making this run-level exists to stop.
      language: params.language === "" ? ctx.request.language : params.language,
    }));

    const events = streamJsonl(PYTHON, ["-I", SCRIPT], jobs, {
      env: { AVS_STT_MODEL: params.model },
      signal: ctx.signal,
      onLog: (line) => ctx.report("stt", line),
    });

    for await (const event of events) {
      if (event.type === "fatal") throw new Error(`mlx/whisper-small failed to load: ${event.error}`);
      if (event.type !== "result") continue;

      if (!event.ok) {
        yield { unitId: event.unitId, ok: false, error: event.error };
        continue;
      }
      const words = event["words"];
      if (!Array.isArray(words)) {
        yield { unitId: event.unitId, ok: false, error: "sidecar returned no words array" };
        continue;
      }
      yield {
        unitId: event.unitId, ok: true, paths: [],
        out: { words: words as { word: string; startMs: number; endMs: number }[] },
      };
    }
  },
});
