import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { canImport, runTrackSidecar } from "@shared/track-sidecar.ts";
import { MatteOut } from "@stages/matte/schema.ts";

/**
 * A person matte with SAM 2.1 tiny (facebook/sam2.1-hiera-tiny: code and checkpoint
 * Apache-2.0), prompted once from the body pose and propagated through the clip, so
 * the edge holds from frame to frame where a per-frame segmenter flickers. Torch on
 * MPS. The only permissive option with temporal propagation (plan 07 §4.7).
 * ponytail: one prompt per clip, not per shot; re-prompt at `shots` cuts when a
 * multi-shot clip loses the person.
 */
export default defineProvider<"matte", { fps: number; longEdge: number }>({
  meta: {
    id: "sam2/tiny", stage: "matte", backend: "python",
    // Measured peak (RSS + MPS driver memory) on the track corpus: docs/experiments.md.
    ramGB: 4.5, heavy: true, costPerUnit: 0, quality: 0.8, version: "1.1.0",
  },
  params: z.strictObject({
    fps: z.number().positive().max(60).default(15),
    longEdge: z.number().int().min(256).max(1920).default(720),
  }),
  weights: () => ["facebook/sam2.1-hiera-tiny", "litert-community/MediaPipe-PoseLandmarker-Lite"],
  isAvailable: () => canImport(["sam2", "torch", "mediapipe", "cv2"]),

  async *run(units, params, ctx) {
    const { path: ffmpeg } = await resolveFfmpeg();
    const spec = { script: "sidecars/track_matte.py", stage: "matte", ext: "mkv",
      env: { AVS_MATTE_MODEL: "sam2-tiny", PYTORCH_ENABLE_MPS_FALLBACK: "1" }, job: { ...params, ffmpeg } };
    yield* runTrackSidecar(spec, units, ctx, (e, maskPath, loadMs) =>
      MatteOut.parse({ maskPath, fps: params.fps, loadMs, frames: e["frames"], measured: e["measured"],
        width: e["width"], height: e["height"], coverage: e["coverage"], peakMemoryGB: e["peakMemoryGB"] }));
  },
});
