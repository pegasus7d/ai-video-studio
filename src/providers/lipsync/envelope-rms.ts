import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { mouthTrack } from "@shared/mouth-track.ts";
import { readMonoPcm } from "@shared/wav.ts";
import "@stages/lipsync/schema.ts";

/**
 * The lip-sync baseline: mouth openness from the narration's loudness, closed between
 * the words `stt` timed. No model, no recogniser — ffmpeg decodes, a pure function
 * measures. Any real viseme provider has to beat it on the `character` corpus.
 */
const RATE = 16_000;

export default defineProvider<"lipsync", { character: string }>({
  meta: {
    id: "envelope/rms", stage: "lipsync", backend: "ffmpeg",
    // A decode and one pass over the samples: a minute of narration is ~4 MB of floats.
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.5, version: "1.0.0",
  },
  params: z.strictObject({
    /** The rig in `characters/` this film's narrator is drawn as. */
    character: z.string().regex(/^[a-z0-9][a-z0-9-]*$/u).default("pip"),
  }),
  async isAvailable() {
    const bin = await resolveFfmpeg().catch(() => undefined);
    return bin === undefined ? { ok: false, reason: "ffmpeg not found" } : { ok: true };
  },

  async *run(units, params) {
    const bin = await resolveFfmpeg();
    for (const unit of units) {
      try {
        const { audioPath, fps, words } = unit.input;
        const pcm = await readMonoPcm(bin.path, audioPath, RATE);
        const mouth = mouthTrack({ pcm, sampleRate: RATE, fps, ...(words === undefined ? {} : { words }) });
        yield { unitId: unit.unitId, ok: true, paths: [], out: { characterId: params.character, mouth } };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
