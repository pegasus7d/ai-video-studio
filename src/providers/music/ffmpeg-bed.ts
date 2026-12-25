import { mkdir, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { Mood } from "@shared/mood.ts";
import { bedArgs } from "@shared/music-bed.ts";
import "@stages/music/schema.ts";

/**
 * A bed, synthesised.
 *
 * `sound.md`: "Sound is half of how a film feels, and the viewer notices a
 * silent one before any frame." The film check agreed — `film_silent` fired on
 * six of eight real films.
 *
 * Synthesised rather than downloaded, and that is a deliberate trade. A real
 * track would sound better and would mean a download, a licence to honour and
 * a file in a repo whose charter is that nothing leaves the laptop. ffmpeg can
 * make a slow, wide drone from oscillators it already ships with; it is modest
 * music, and modest music under a voice is what a bed is. A person who wants a
 * real track points `styles/<id>.yaml` at one and this provider is not used.
 *
 * Deterministic: same duration, same mood, same seed, same bytes — so the
 * artifact caches like everything else.
 */
export default defineProvider<"music", { fadeMs: number; mood?: Mood | undefined }>({
  meta: {
    id: "ffmpeg/bed", stage: "music", backend: "ffmpeg",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.4,
    // 1.1.0: the file is at the bed loudness; the timeline alone applies `gainDb`, which was applied twice. The film's mood (ADR 0035).
    version: "1.1.0",
  },
  params: z.strictObject({
    /** sound.md: end on a bar line with a short fade under the end card. */
    fadeMs: z.number().int().min(0).default(1500),
    /** The film's, from the brief; it has a drone for calm and tense, and plays calm for the rest. */
    mood: Mood.optional(),
  }),

  async isAvailable() {
    const bin = await resolveFfmpeg().catch(() => undefined);
    return bin === undefined ? { ok: false, reason: "ffmpeg not found" } : { ok: true };
  },

  async *run(units, params, ctx) {
    const bin = await resolveFfmpeg();

    for (const unit of units) {
      try {
        const { durationMs, mood, gainDb } = unit.input;
        const audioPath = ctx.artifactPath("music", unit.unitId, unit.inputHash, "wav");
        await mkdir(dirname(audioPath), { recursive: true });

        await runOrThrow(bin.path, bedArgs({
          durationMs, mood: params.mood ?? mood, fadeMs: params.fadeMs, outPath: audioPath,
        }), { signal: ctx.signal });

        await stat(audioPath);
        yield {
          unitId: unit.unitId, ok: true, paths: [audioPath],
          out: { audioPath, durationMs, gainDb },
        };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
