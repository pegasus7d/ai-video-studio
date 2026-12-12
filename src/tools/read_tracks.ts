import { readFileSync } from "node:fs";
import { z } from "zod";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, latestRun, outOf } from "@core/manifest.ts";
import { defineTool, MANIFEST } from "@core/tool.ts";
import { handSummary } from "@shared/tracks-summary.ts";
import { CameraOut, CameraPath, LandmarksOut, LandmarkTracks, MatteOut, ShotsOut } from "@shared/tracks.ts";

const ANALYSES = ["shots", "landmarks", "matte", "camera"] as const;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * What the analysis of a footage film found, per clip, in numbers a 7B can use:
 * the cuts, when hands are in view and when an arm reaches out, how much of the
 * clip each measurement resolved, where the camera was lost and why, and which provider made it. An analysis that has
 * not run is named in `notRun` — an effect asked to follow it must be refused, not
 * drawn in screen space without a word (plan 07 §4.7, `track_unresolved`).
 */
export default defineTool({
  meta: {
    name: "read_tracks",
    mutates: false,
    costs: "ms",
    local: true,
    summary: "Per clip of a footage film: its cuts, when hands are in view and reach out, and how much each analysis resolved.",
  },
  input: z.strictObject({
    run: z.string().optional().describe("Run id; omit for the most recent run."),
  }),
  output: z.strictObject({
    runId: z.string(),
    clips: z.array(z.record(z.string(), z.unknown())),
    notRun: z.array(z.string()),
  }),
  run: ({ run }, ctx) => {
    const db = createDb(ctx.dbPath ?? MANIFEST);
    const runId = run ?? latestRun(db);
    if (runId === undefined) throw new Error("no runs recorded yet");
    const used = artifactsUsedBy(db, runId).filter((a) => a.status === "ok");
    const clips = new Map<string, Record<string, unknown>>();
    const clip = (unitId: string) => {
      const index = unitId.split("-").at(-1) ?? "0000";
      const c = clips.get(index) ?? { clip: Number(index) };
      clips.set(index, c);
      return c;
    };
    for (const a of used) {
      if (a.stage === "shots") clip(a.unitId)["shots"] = { provider: a.providerId, shots: outOf(a, ShotsOut).shots };
      if (a.stage === "landmarks") {
        const out = outOf(a, LandmarksOut);
        const tracks = LandmarkTracks.parse(JSON.parse(readFileSync(out.tracksPath, "utf8")));
        const s = handSummary(tracks.frames, out.fps);
        clip(a.unitId)["hands"] = { provider: a.providerId, measured: r2(s.measured), spans: s.spans, reaches: s.reaches };
      }
      if (a.stage === "matte") {
        const out = outOf(a, MatteOut);
        // Over the frames with a person in them: how big the person is, not how often.
        const mean = out.coverage.reduce((x, y) => x + y, 0) / Math.max(1, out.measured);
        clip(a.unitId)["matte"] = { provider: a.providerId, measured: r2(out.measured / Math.max(1, out.frames)), meanCoverage: r2(mean) };
      }
      if (a.stage === "camera") {
        const out = outOf(a, CameraOut);
        const path = CameraPath.parse(JSON.parse(readFileSync(out.cameraPath, "utf8")));
        const step = Math.round(1000 / path.fps);
        const lost: { fromMs: number; toMs: number; reason: string }[] = [];
        for (const f of path.frames.filter((x) => x.status === "unresolved")) {
          const last = lost.at(-1);
          if (last !== undefined && last.toMs === f.tMs) last.toMs = f.tMs + step;
          else lost.push({ fromMs: f.tMs, toMs: f.tMs + step, reason: f.reason ?? "" });
        }
        clip(a.unitId)["camera"] = { provider: a.providerId, locked: r2(out.measured / Math.max(1, out.frames)), lost };
      }
    }
    const ran = new Set(used.map((a) => a.stage));
    return {
      runId,
      clips: [...clips.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, c]) => c),
      notRun: ANALYSES.filter((k) => !ran.has(k)),
    };
  },
});
