import { copyFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { listen } from "@shared/sound-check.ts";
import { loadLibrary } from "@shared/sounds.ts";
import "@stages/sfx/schema.ts";

/** The library's own recordings (`sounds/library.yaml`, ADR 0055), as they are. What it does not have it passes on. */
export default defineProvider<"sfx", Record<never, never>>({
  meta: { id: "library/cc0", stage: "sfx", backend: "none", ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.95, version: "1.0.0" },
  params: z.strictObject({}),
  isAvailable: async () => ({ ok: true }),

  async *run(units, _params, ctx) {
    const library = loadLibrary();
    for (const u of units) {
      if (u.input.from !== "library") { yield { unitId: u.unitId, ok: false, declined: true, error: "not in the library: it has to be made" }; continue; }
      try {
        const own = library[u.input.name];
        if (own === undefined) throw new Error(`${u.input.name} is not in the library`);
        const audioPath = ctx.artifactPath("sfx", u.unitId, u.inputHash, "flac");
        await mkdir(dirname(audioPath), { recursive: true });
        await copyFile(own.path, audioPath);
        const { path: ffmpeg } = await resolveFfmpeg();
        const { durationMs, lufs } = await listen(ffmpeg, audioPath, ctx.signal);
        yield { unitId: u.unitId, ok: true, paths: [audioPath], out: { audioPath, durationMs, lufs } };
      } catch (err) {
        yield { unitId: u.unitId, ok: false, error: String(err) };
      }
    }
  },
});
