import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { streamJsonl } from "@core/sidecar.ts";
import "@stages/transcribe/schema.ts";

/**
 * Whisper on MLX in TRANSCRIPTION mode (plan 07 §4.4, S7): the same sidecar as
 * `mlx/whisper-small` (stt), given no known text, so it writes the words itself.
 *
 * Whisper is trained on clean transcripts and drops "um" and "uh" unless its prompt
 * is itself disfluent — the widely used workaround, not a guarantee, so the prompt is
 * a param and whether fillers survive is measured (docs/experiments.md, `clip-edit`).
 */
const PYTHON = process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");
const SCRIPT = resolve("sidecars/mlx_stt.py");

export default defineProvider<"transcribe", { model: string; language: string; prompt: string }>({
  meta: {
    id: "mlx/whisper-asr", stage: "transcribe", backend: "mlx",
    ramGB: 1.2, heavy: false, costPerUnit: 0, quality: 0.8, 
    // 1.1.0: words it guessed at over other sounds are dropped, and a clip nobody speaks in has none.
    version: "1.1.0",
  },
  params: z.strictObject({
    model: z.string().default("mlx-community/whisper-small-mlx"),
    /** Pinned, not detected: see `mlx/whisper-small` for the clip that came back Chinese. */
    language: z.string().regex(/^([a-z]{2})?$/u, "an ISO 639-1 code, e.g. en").default(""),
    prompt: z.string().default("Umm, so, uh, let me think. Like, hmm... okay, I mean, uh, yeah."),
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
      // ffmpeg inside mlx_whisper reads the clip's sound straight from the video.
      audioPath: unit.input.clipPath,
      text: params.prompt, unknown: true,
      language: params.language === "" ? ctx.request.language : params.language,
    }));
    const events = streamJsonl(PYTHON, ["-I", SCRIPT], jobs, {
      env: { AVS_STT_MODEL: params.model },
      signal: ctx.signal,
      onLog: (line) => ctx.report("transcribe", line),
    });
    for await (const event of events) {
      if (event.type === "fatal") throw new Error(`mlx/whisper-asr failed to load: ${event.error}`);
      if (event.type !== "result") continue;
      if (!event.ok) { yield { unitId: event.unitId, ok: false, error: event.error }; continue; }
      const words = event["words"];
      if (!Array.isArray(words)) { yield { unitId: event.unitId, ok: false, error: "sidecar returned no words array" }; continue; }
      yield { unitId: event.unitId, ok: true, paths: [], out: { words: words as Array<{ word: string; startMs: number; endMs: number }> } };
    }
  },
});
