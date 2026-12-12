import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import type { CameraFrame } from "@shared/tracks.ts";
import "@stages/camera/schema.ts";

/**
 * A made-up camera that pans right slowly (plan 07 S14): the scene slides left 5 % of
 * the width a second, every frame measured. No clip read — what `--profile mock-track`
 * and the world-lock tests follow in seconds.
 */
const SLIDE = 0.05;

export default defineProvider<"camera", { fps: number }>({
  meta: {
    id: "mock/camera", stage: "camera", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.1, version: "1.0.0",
  },
  params: z.strictObject({ fps: z.number().positive().max(60).default(10) }),
  isAvailable: async () => ({ ok: true }),

  async *run(units, params, ctx) {
    for (const unit of units) {
      const n = Math.max(1, Math.round((unit.input.durationMs * params.fps) / 1000));
      const frames = Array.from({ length: n }, (_, i): CameraFrame => {
        const tMs = Math.round((i * 1000) / params.fps);
        return { tMs, status: "measured", anchorMs: 0, anchorToFrame: [[1, 0, -SLIDE * (tMs / 1000)], [0, 1, 0], [0, 0, 1]] };
      });
      const cameraPath = ctx.artifactPath("camera", unit.unitId, unit.inputHash, "json");
      await mkdir(dirname(cameraPath), { recursive: true });
      await writeFile(cameraPath, JSON.stringify({ fps: params.fps, width: 320, height: 180, frames }));
      yield { unitId: unit.unitId, ok: true, paths: [cameraPath],
        out: { cameraPath, fps: params.fps, frames: n, measured: n, width: 320, height: 180, loadMs: 0, peakMemoryGB: 0 } };
    }
  },
});
