import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { canImport, runTrackSidecar } from "@shared/track-sidecar.ts";
import { MatteOut } from "@stages/matte/schema.ts";

/**
 * A person matte frame by frame with MediaPipe's selfie segmenter (Apache-2.0 weights,
 * litert-community/MediaPipe-ImageSegmenter-Selfie-Square). Fast and coarse, with no
 * memory between frames — the first pass §4.7 names, measured against `sam2/tiny`.
 */
export default defineProvider<"matte", { fps: number; longEdge: number }>({
  meta: {
    id: "mediapipe/selfie", stage: "matte", backend: "python",
    ramGB: 0.4, heavy: false, costPerUnit: 0, quality: 0.5, version: "1.0.0",
  },
  params: z.strictObject({
    fps: z.number().positive().max(60).default(15),
    longEdge: z.number().int().min(256).max(1920).default(720),
  }),
  weights: () => ["litert-community/MediaPipe-ImageSegmenter-Selfie-Square"],
  isAvailable: () => canImport(["mediapipe", "cv2"]),

  async *run(units, params, ctx) {
    const { path: ffmpeg } = await resolveFfmpeg();
    const spec = { script: "sidecars/track_matte.py", stage: "matte", ext: "mkv",
      env: { AVS_MATTE_MODEL: "selfie" }, job: { ...params, ffmpeg } };
    yield* runTrackSidecar(spec, units, ctx, (e, maskPath, loadMs) =>
      MatteOut.parse({ maskPath, fps: params.fps, loadMs, frames: e["frames"], measured: e["measured"],
        width: e["width"], height: e["height"], coverage: e["coverage"], peakMemoryGB: e["peakMemoryGB"] }));
  },
});
