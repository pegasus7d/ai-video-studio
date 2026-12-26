import { copyFile, mkdir } from "node:fs/promises";
import { dirname, extname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import "@stages/image/schema.ts";

/**
 * The still of a painted shot (ADR 0041): the picture of its place, from the series bible. The
 * clip covers it whole, so drawing one with FLUX would be a minute a shot that nobody sees.
 */
export default defineProvider<"image", Record<never, never>>({
  meta: {
    id: "series/place", stage: "image", backend: "fixture",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.5, version: "1.0.0",
  },
  params: z.strictObject({}),
  isAvailable: async () => ({ ok: true }),
  async *run(units, _params, ctx) {
    for (const unit of units) {
      try {
        const from = unit.input.still;
        if (from === undefined) throw new Error("this shot has no place of a series: series/place is for profiles that plan their shots with ollama/h3-shots");
        const imagePath = ctx.artifactPath("image", unit.unitId, unit.inputHash, extname(from).slice(1));
        await mkdir(dirname(imagePath), { recursive: true });
        await copyFile(from, imagePath);
        const { path: ffmpeg } = await resolveFfmpeg();
        const probe = await runOrThrow(ffmpeg.replace(/ffmpeg$/u, "ffprobe"), ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", imagePath]);
        const [width = 0, height = 0] = probe.stdout.trim().split("x").map(Number);
        yield { unitId: unit.unitId, ok: true, paths: [imagePath], out: { imagePath, width, height } };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
