import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import "@stages/matte/schema.ts";

/**
 * A made-up person: a still ellipse, centre-bottom, as the grey FFV1 mask the real
 * providers write (plan 07 S13). No model and no clip read — the matte sandwich with
 * `--profile mock-track` in seconds.
 */
const [W, H] = [160, 90];
const [RX, RY] = [0.18, 0.45];

export default defineProvider<"matte", { fps: number }>({
  meta: {
    id: "mock/matte", stage: "matte", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.1, version: "1.0.0",
  },
  params: z.strictObject({ fps: z.number().positive().max(60).default(10) }),
  isAvailable: async () => ({ ok: true }),

  async *run(units, params, ctx) {
    const { path: ffmpeg } = await resolveFfmpeg();
    for (const unit of units) {
      try {
        const n = Math.max(1, Math.round((unit.input.durationMs * params.fps) / 1000));
        const maskPath = ctx.artifactPath("matte", unit.unitId, unit.inputHash, "mkv");
        await mkdir(dirname(maskPath), { recursive: true });
        await runOrThrow(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i",
          `color=black:s=${W}x${H}:r=${params.fps},format=gray,geq=lum='255*lt(hypot((X-W/2)/(W*${RX}),(Y-H*0.55)/(H*${RY})),1)'`,
          "-frames:v", String(n), "-c:v", "ffv1", "-pix_fmt", "gray", maskPath]);
        // The ellipse's area as a share of the frame (it fits inside it).
        const coverage = Array.from({ length: n }, () => Math.round(Math.PI * RX * RY * 1000) / 1000);
        yield { unitId: unit.unitId, ok: true, paths: [maskPath],
          out: { maskPath, coverage, fps: params.fps, frames: n, measured: n, width: W, height: H, loadMs: 0, peakMemoryGB: 0 } };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
