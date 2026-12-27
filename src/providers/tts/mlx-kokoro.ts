import { access, writeFile } from "node:fs/promises";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { styled } from "@shared/voice-style.ts";
import { engineOf, langCodeFor, ttsText, voiceFor, voiceWarning } from "@shared/voices.ts";
import { pcmWav, readMonoPcm } from "@shared/wav.ts";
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
    // 1.1.0: sends the voice's langCode (a Hindi voice read Devanagari by English rules)
    // and non-English text one sentence per line, which espeak would otherwise truncate.
    ramGB: 0.6, heavy: false, costPerUnit: 0, quality: 0.75, version: "1.1.0",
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

    const voice = voiceFor(ctx.request.language, params.voice);
    const theirs = (u: (typeof units)[number]) => u.input.voice ?? voice; // a character's, in a film where they talk (ADR 0044)
    const own = (u: (typeof units)[number]) => (engineOf(theirs(u)) === "kokoro" ? theirs(u) : voice);
    // One stand-in for two characters would paint a whole film in which they sound the same.
    if (new Set(units.map(own)).size < new Set(units.map(theirs)).size) {
      for (const u of units) yield { unitId: u.unitId, ok: false, error: `${[...new Set(units.map(theirs).filter((v) => engineOf(v) !== "kokoro"))].join(" and ")} could not speak, and two characters would get the same voice` };
      return;
    }
    const jobs = units.map((unit) => {
      if (own(unit) !== theirs(unit)) ctx.report(unit.unitId, `its own tool did not speak it, and Kokoro has no ${theirs(unit)}: spoken by ${voice}`);
      const langCode = langCodeFor(own(unit));
      return {
        unitId: unit.unitId,
        text: ttsText(unit.input.text, langCode),
        outPath: ctx.artifactPath("tts", unit.unitId, unit.inputHash, "wav"),
        voice: own(unit), langCode,
        speed: params.speed,
      };
    });

    const events = streamJsonl(PYTHON, ["-I", SCRIPT], jobs, {
      env: { AVS_TTS_MODEL: params.model, AVS_TTS_VOICE: voice },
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
      const [audioPath, sampleRate] = [String(event["audioPath"]), Number(event["sampleRate"])];
      let durationMs = Number(event["audioDurationMs"]);
      const unit = units.find((u) => u.unitId === event.unitId)!;
      if (unit.input.style !== undefined) {
        const spoken = await styled(await readMonoPcm((await resolveFfmpeg()).path, audioPath, sampleRate), sampleRate, unit.input.style);
        await writeFile(audioPath, pcmWav(spoken, sampleRate));
        durationMs = Math.round((spoken.length / sampleRate) * 1000);
      }
      yield { unitId: event.unitId, ok: true, paths: [audioPath], out: { audioPath, durationMs, sampleRate, voice: own(unit) } };
    }
  },
});
