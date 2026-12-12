import { readFile } from "node:fs/promises";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { canImport, runTrackSidecar } from "@shared/track-sidecar.ts";
import { LandmarkTracks } from "@shared/tracks.ts";
import { LandmarksOut } from "@stages/landmarks/schema.ts";

/**
 * Hands (21 points each) and body pose with MediaPipe Tasks, on the CPU, in a Python
 * sidecar (`sidecars/track_landmarks.py`). Plan 07 §4.7 suggested running it in the
 * renderer's headless Chrome; the sidecar was chosen because the frames come from
 * OpenCV either way and the protocol already exists (ADR 0002). Task models:
 * litert-community/MediaPipe-HandLandmarker-Full and -PoseLandmarker-Lite, both
 * Apache-2.0 on their cards (checked 2026-12-12).
 *
 * The file the sidecar writes is parsed here before it is stored: a frame that
 * claims no hand yet carries points is refused, not kept (`TrackFrame`).
 */
export default defineProvider<"landmarks", { fps: number; longEdge: number }>({
  meta: {
    id: "mediapipe/tasks", stage: "landmarks", backend: "python",
    // ru_maxrss on two clips: 0.31-0.34 GB (docs/experiments.md, `track`).
    ramGB: 0.4, heavy: false, costPerUnit: 0, quality: 0.7, version: "1.0.0",
  },
  params: z.strictObject({
    /** Samples per second of footage. Effects are drawn at 30; a hand moves less than that. */
    fps: z.number().positive().max(60).default(15),
    /** Analysis resolution (plan 07 §4.7: 720p long edge, upsampled in the page). */
    longEdge: z.number().int().min(256).max(1920).default(720),
  }),
  weights: () => ["litert-community/MediaPipe-HandLandmarker-Full", "litert-community/MediaPipe-PoseLandmarker-Lite"],
  isAvailable: () => canImport(["mediapipe", "cv2"]),

  async *run(units, params, ctx) {
    const spec = { script: "sidecars/track_landmarks.py", stage: "landmarks", ext: "json", job: params };
    for await (const r of runTrackSidecar(spec, units, ctx, (e, tracksPath, loadMs) => ({ e, tracksPath, loadMs }))) {
      if (!r.ok) {
        yield r;
        continue;
      }
      const { e, tracksPath, loadMs } = r.out;
      const tracks = LandmarkTracks.safeParse(JSON.parse(await readFile(tracksPath, "utf8")));
      if (!tracks.success) {
        yield { unitId: r.unitId, ok: false, error: `track file refused: ${tracks.error.issues[0]?.message ?? ""}` };
        continue;
      }
      const measured = tracks.data.frames.filter((f) => f.status === "measured").length;
      ctx.report(r.unitId, `${measured}/${tracks.data.frames.length} frames with a hand`);
      yield { ...r, out: LandmarksOut.parse({
        tracksPath, fps: params.fps, frames: tracks.data.frames.length, measured,
        width: tracks.data.width, height: tracks.data.height, loadMs, peakMemoryGB: e["peakMemoryGB"],
      }) };
    }
  },
});
