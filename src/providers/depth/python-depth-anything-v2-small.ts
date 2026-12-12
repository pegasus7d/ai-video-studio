import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { canImport, runTrackSidecar } from "@shared/track-sidecar.ts";
import { DepthOut } from "@stages/depth/schema.ts";

/**
 * Relative depth per sampled frame with Depth-Anything-V2 **Small** through transformers
 * on MPS (weights Apache-2.0; Base and Large are CC-BY-NC and never loaded). Plan 07
 * names Apple's CoreML conversion; the torch weights are the same model and need no
 * coremltools in the shared venv. Measured in the S14 spike: 0.15–0.23 s a frame after
 * load, 2.11 GB peak — hence `heavy`. Off by default (no profile routes `depth`).
 */
export default defineProvider<"depth", { fps: number; longEdge: number }>({
  meta: {
    id: "python/depth-anything-v2-small", stage: "depth", backend: "python",
    // 1.1.0: a still (a supplied picture, motion B) is also two parallax layers.
    ramGB: 2.2, heavy: true, costPerUnit: 0, quality: 0.5, version: "1.1.0",
  },
  params: z.strictObject({
    fps: z.number().positive().max(30).default(5),
    longEdge: z.number().int().min(256).max(1920).default(720),
  }),
  weights: () => ["depth-anything/Depth-Anything-V2-Small-hf"],
  isAvailable: () => canImport(["torch", "transformers", "cv2"]),

  async *run(units, params, ctx) {
    const { path: ffmpeg } = await resolveFfmpeg();
    const spec = { script: "sidecars/track_depth.py", stage: "depth", ext: "mkv", job: { ...params, ffmpeg } };
    yield* runTrackSidecar(spec, units, ctx, (e, depthPath, loadMs) =>
      DepthOut.parse({ depthPath, fps: params.fps, loadMs, frames: e["frames"], measured: e["measured"],
        width: e["width"], height: e["height"], peakMemoryGB: e["peakMemoryGB"],
        ...(e["layers"] === undefined ? {} : { layers: e["layers"], ms: e["ms"] }) }));
  },
});
