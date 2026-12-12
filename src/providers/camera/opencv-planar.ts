import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { canImport, runTrackSidecar } from "@shared/track-sidecar.ts";
import { CameraOut } from "@stages/camera/schema.ts";

/**
 * The camera's path as a planar homography per sampled frame (plan 07 §4.7, S14):
 * ORB features + RANSAC against the anchor frame through keyframes, CPU OpenCV, no
 * model. Locks an effect to a distant or flat background through pans and shake; a
 * frame whose matches do not fit one plane (parallax, a cut) is `unresolved`.
 */
export default defineProvider<"camera", { fps: number; longEdge: number }>({
  meta: {
    id: "opencv/planar", stage: "camera", backend: "python",
    ramGB: 0.3, heavy: false, costPerUnit: 0, quality: 0.5, version: "1.0.0",
  },
  params: z.strictObject({
    fps: z.number().positive().max(60).default(15),
    longEdge: z.number().int().min(256).max(1920).default(720),
  }),
  isAvailable: () => canImport(["cv2", "numpy"]),

  async *run(units, params, ctx) {
    const spec = { script: "sidecars/track_camera.py", stage: "camera", ext: "json", job: { ...params } };
    yield* runTrackSidecar(spec, units, ctx, (e, cameraPath, loadMs) =>
      CameraOut.parse({ cameraPath, fps: params.fps, loadMs, frames: e["frames"], measured: e["measured"],
        width: e["width"], height: e["height"], peakMemoryGB: e["peakMemoryGB"] }));
  },
});
