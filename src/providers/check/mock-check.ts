import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import "@stages/check/schema.ts";

/**
 * Finds nothing, and turns a mock render, which is no film, into a small one as long as the scene's shots, with a colour and
 * a tone of its own: an episode made with mock tools can then really be joined and looked at (ADR 0056).
 */
export default defineProvider<"check", Record<never, never>>({
  meta: {
    id: "mock/check", stage: "check", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.1, version: "1.0.0",
  },
  params: z.strictObject({}),
  isAvailable: async () => {
    try { await resolveFfmpeg(); return { ok: true }; } catch (err) { return { ok: false, reason: String(err) }; }
  },

  async *run(units, _params, ctx) {
    const { path: ffmpeg } = await resolveFfmpeg();
    for (const u of units) {
      const videoPath = ctx.artifactPath("check", u.unitId, u.inputHash, "mp4");
      await mkdir(dirname(videoPath), { recursive: true });
      const durationMs = Math.max(1000, u.input.shots.reduce((n, s) => n + s.durationMs, 0)), seconds = String(durationMs / 1000);
      const hue = Number.parseInt(u.inputHash.slice(0, 4), 16) % 360 || 0;
      await runOrThrow(ffmpeg, ["-y", "-v", "error", "-nostdin", "-f", "lavfi", "-i", `testsrc2=s=320x180:r=24:d=${seconds},hue=h=${hue}`, "-f", "lavfi", "-i", `sine=f=${200 + hue}:d=${seconds},volume=-5dB`,
        "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-t", seconds, videoPath], { signal: ctx.signal });
      yield { unitId: u.unitId, ok: true, paths: [videoPath], out: {
        videoPath, durationMs, lufs: -16, peakDb: -5, findings: [], shots: u.input.shots.map(({ index, startMs, durationMs: long }) => ({ index, startMs, durationMs: long })),
      } };
    }
  },
});
