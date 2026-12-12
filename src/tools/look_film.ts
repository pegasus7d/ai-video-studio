import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, latestRun } from "@core/manifest.ts";
import { filmFromArtifact, timelineFromArtifact } from "@core/timeline-read.ts";
import { defineTool, MANIFEST } from "@core/tool.ts";
import { lookSheets } from "@shared/pixel-check/look.ts";

/**
 * Look at a film: three contact sheets and the box of every piece of text on them.
 *
 * The sheets are for the person (one frame per shot, a strip across each seam, the
 * same frames at phone width). A local 7B cannot see an image, so what it gets is
 * the boxes — what was drawn where, in canvas pixels — which it can reason about.
 * Read-only: it opens the film's own composition, it renders nothing.
 */
export default defineTool({
  meta: {
    name: "look_film",
    mutates: false,
    costs: "ms",
    local: true,
    summary: "Contact sheets of a run's film (per shot, per seam, phone width) and where its text is drawn.",
  },
  input: z.strictObject({
    run: z.string().optional().describe("Run id; omit for the most recent run."),
  }),
  output: z.strictObject({
    runId: z.string(),
    sheets: z.record(z.string(), z.string()),
    boxes: z.array(z.unknown()),
  }),
  run: async ({ run }, ctx) => {
    const dbPath = ctx.dbPath ?? MANIFEST;
    const db = createDb(dbPath);
    const runId = run ?? latestRun(db);
    if (runId === undefined) throw new Error("no runs recorded yet");
    const compose = artifactsUsedBy(db, runId).find((a) => a.stage === "compose");
    const timeline = timelineFromArtifact(compose?.out as never);
    if (timeline === undefined) {
      throw new Error(`run ${runId}: no compose artifact — it never reached a timeline`);
    }
    const artifacts = resolve(dirname(dbPath));
    const { sheets, boxes } = await lookSheets(filmFromArtifact(compose?.out as never) ?? timeline, {
      dir: join(artifacts, "look", runId), assetBase: `file://${artifacts}`,
    });
    return { runId, sheets, boxes: [...boxes] };
  },
});
