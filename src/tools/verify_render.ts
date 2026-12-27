import { z } from "zod";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, latestRun } from "@core/manifest.ts";
import { timelineFromArtifact } from "@core/timeline-read.ts";
import { defineTool, MANIFEST } from "@core/tool.ts";
import { Evidence } from "@shared/film-check/rules.ts";
import { RenderCheck, verifyRender } from "@shared/render-verify.ts";

/**
 * Whether the rendered file is the film the Timeline asked for.
 *
 * Size, frame rate, length and sound are fixed from the Timeline; the file is then
 * decoded in full and seeked three times. A check that could not run says `not_run`
 * — a missing render is never a pass — and `remaining` says what even a clean
 * result does not establish, so "verified" cannot be read as "good".
 */
export default defineTool({
  meta: {
    name: "verify_render",
    mutates: false,
    costs: "ms",
    local: true,
    summary: "Whether a run's rendered file matches its Timeline: size, fps, length, sound, decodes.",
  },
  input: z.strictObject({
    run: z.string().optional().describe("Run id; omit for the most recent run."),
  }),
  output: z.strictObject({
    runId: z.string(),
    path: z.string().optional(),
    evidence: z.record(RenderCheck, Evidence),
    problems: z.array(z.string()),
    remaining: z.array(z.string()),
  }),
  run: async ({ run }, ctx) => {
    const db = createDb(ctx.dbPath ?? MANIFEST);
    const runId = run ?? latestRun(db);
    if (runId === undefined) throw new Error("no runs recorded yet");

    const used = artifactsUsedBy(db, runId);
    const timeline = timelineFromArtifact(used.find((a) => a.stage === "compose")?.out as never);
    if (timeline === undefined) {
      throw new Error(`run ${runId}: no compose artifact, so nothing says what was asked for`);
    }
    const render = used.find((a) => a.stage === "render")?.out as { videoPath?: string; durationMs?: number } | null;
    // A film of a series is longer than its Timeline by its intro and title card (ADR 0052): the renderer recorded by how much.
    const storyMs = Math.max(0, ...timeline.segments.map((s) => s.startMs + s.durationMs));
    const v = await verifyRender(timeline, render?.videoPath, Math.max(0, (render?.durationMs ?? storyMs) - storyMs));
    return {
      runId,
      ...(v.path === undefined ? {} : { path: v.path }),
      evidence: v.evidence, problems: v.problems, remaining: v.remaining,
    };
  },
});
