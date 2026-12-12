import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { canImport, runTrackSidecar } from "@shared/track-sidecar.ts";
import { shotsFromCuts } from "@shared/tracks.ts";
import { ShotsOut } from "@stages/shots/schema.ts";

/**
 * Cuts with PySceneDetect's content detector (BSD-3-Clause), plus which shot resumes
 * an earlier setup (`sidecars/track_shots.py`). No weights; a CPU subprocess.
 */
export default defineProvider<"shots", { threshold: number }>({
  meta: {
    id: "pyscenedetect/content", stage: "shots", backend: "python",
    ramGB: 0.3, heavy: false, costPerUnit: 0, quality: 0.7, version: "1.0.0",
  },
  params: z.strictObject({
    /** PySceneDetect's own content threshold (its default, 27). Lower finds more cuts. */
    threshold: z.number().min(5).max(80).default(27),
  }),
  isAvailable: () => canImport(["scenedetect", "cv2"]),

  async *run(units, params, ctx) {
    const spec = { script: "sidecars/track_shots.py", stage: "shots", ext: "json", job: params };
    const byId = new Map(units.map((u) => [u.unitId, u.input.durationMs]));
    for await (const r of runTrackSidecar(spec, units, ctx, (e) => e)) {
      if (!r.ok) {
        yield r;
        continue;
      }
      const shots = shotsFromCuts(r.out["cuts"] as number[], byId.get(r.unitId) ?? 0);
      const resumes = r.out["resumes"] as Record<string, number>;
      yield { unitId: r.unitId, ok: true, paths: [], out: ShotsOut.parse({
        shots: shots.map((s, i) => (resumes[i] === undefined ? s : { ...s, resumes: resumes[i] })),
      }) };
    }
  },
});
