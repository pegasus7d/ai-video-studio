import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import type { TrackFrame } from "@shared/tracks.ts";
import "@stages/landmarks/schema.ts";

/**
 * A made-up person who reaches out once (plan 07 S13): right arm in at the shoulder,
 * out to the side between 40 and 55 % of the clip, back by 80 %. No model, no clip
 * read — what `--profile mock-track` and the effect tests react to in seconds.
 */
const SHOULDER = { L: [0.45, 0.4], R: [0.55, 0.4] } as const;
const OUT: readonly [number, number] = [0.85, 0.45];
const FACE: [number, number, number, number] = [0.45, 0.14, 0.1, 0.2];

/** How far out the arm is, 0–1, at a share of the clip. */
const reach = (u: number): number => (u < 0.4 ? 0 : u < 0.55 ? (u - 0.4) / 0.15 : u < 0.65 ? 1 : u < 0.8 ? (0.8 - u) / 0.15 : 0);

function frameAt(tMs: number, u: number): TrackFrame {
  const k = reach(u);
  const wrist: [number, number] = [SHOULDER.R[0] + k * (OUT[0] - SHOULDER.R[0]), 0.6 + k * (OUT[1] - 0.6)];
  // The index tip (8) a little beyond the wrist; every other point on the wrist.
  const points = Array.from({ length: 21 }, (_, i): [number, number] => (i === 8 ? [wrist[0] + 0.03, wrist[1] - 0.02] : wrist));
  const pose = Array.from({ length: 33 }, (_, i): [number, number, number] =>
    i === 11 ? [...SHOULDER.L, 1] : i === 12 ? [...SHOULDER.R, 1] : [0.5, 0.5, 1]);
  return { tMs, status: "measured", hands: [{ side: "R", sideFrom: "pose", score: 0.9, points }], pose, face: FACE };
}

export default defineProvider<"landmarks", { fps: number }>({
  meta: {
    id: "mock/landmarks", stage: "landmarks", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.1, version: "1.0.0",
  },
  params: z.strictObject({ fps: z.number().positive().max(60).default(10) }),
  isAvailable: async () => ({ ok: true }),

  async *run(units, params, ctx) {
    for (const unit of units) {
      const n = Math.max(1, Math.round((unit.input.durationMs * params.fps) / 1000));
      const frames = Array.from({ length: n }, (_, i) => frameAt(Math.round((i * 1000) / params.fps), i / n));
      const tracksPath = ctx.artifactPath("landmarks", unit.unitId, unit.inputHash, "json");
      await mkdir(dirname(tracksPath), { recursive: true });
      await writeFile(tracksPath, JSON.stringify({ fps: params.fps, width: 320, height: 180, frames }));
      yield { unitId: unit.unitId, ok: true, paths: [tracksPath],
        out: { tracksPath, fps: params.fps, frames: n, measured: n, width: 320, height: 180, loadMs: 0, peakMemoryGB: 0 } };
    }
  },
});
