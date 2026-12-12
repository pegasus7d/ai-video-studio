import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { shotsFromCuts } from "@shared/tracks.ts";
import "@stages/shots/schema.ts";

/**
 * Cuts from ffmpeg's own scene score: the no-install fallback for `shots` (plan 07
 * §4.7). It cannot say which shot resumes an earlier one; `pyscenedetect/content` can.
 */
export default defineProvider<"shots", { threshold: number }>({
  meta: {
    id: "ffmpeg/scene", stage: "shots", backend: "ffmpeg",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.5, version: "1.0.0",
  },
  params: z.strictObject({
    /** ffmpeg's `scene` score, 0–1, above which a frame starts a new shot. */
    threshold: z.number().min(0.05).max(0.95).default(0.3),
  }),
  async isAvailable() {
    const bin = await resolveFfmpeg().catch(() => undefined);
    return bin === undefined ? { ok: false, reason: "ffmpeg not found" } : { ok: true };
  },

  async *run(units, params, ctx) {
    const { path: ffmpeg } = await resolveFfmpeg();
    for (const unit of units) {
      try {
        const { stderr } = await runOrThrow(ffmpeg, ["-hide_banner", "-nostats", "-i", unit.input.clipPath, "-an",
          "-vf", `select='gt(scene,${params.threshold})',showinfo`, "-f", "null", "-"], { signal: ctx.signal });
        const cuts = [...stderr.matchAll(/pts_time:([\d.]+)/gu)].map((m) => Math.round(Number(m[1]) * 1000));
        yield { unitId: unit.unitId, ok: true, paths: [], out: { shots: shotsFromCuts(cuts, unit.input.durationMs) } };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
