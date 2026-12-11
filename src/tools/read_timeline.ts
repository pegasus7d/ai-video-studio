import { z } from "zod";
import { artifactsUsedBy, latestRun } from "@core/manifest.ts";
import { createDb } from "@core/db/client.ts";
import { join } from "node:path";
import { defineTool } from "@core/tool.ts";
import { timelineFromArtifact } from "@core/timeline-read.ts";
import type { Timeline } from "@core/timeline.ts";

/**
 * What the film currently is.
 *
 * The first thing any director does, local or host. A host gets the whole Timeline
 * and can read it; the local 7B gets `catalogue`, one line a shot, because sixteen
 * thousand tokens of JSON would be the prompt and leave no room for the instruction.
 */
export default defineTool({
  meta: {
    name: "read_timeline",
    mutates: false,
    costs: "ms",
    local: true,
    summary: "The shots, their timings and their captions, for a run (default: the latest).",
  },
  input: z.strictObject({
    run: z.string().optional().describe("Run id; omit for the most recent run."),
  }),
  output: z.strictObject({
    runId: z.string(),
    timeline: z.unknown(),
    catalogue: z.string(),
  }),
  run: ({ run }) => {
    const db = createDb(join("artifacts", "manifest.db"));
    const runId = run ?? latestRun(db);
    if (runId === undefined) throw new Error("no runs recorded yet");

    const compose = artifactsUsedBy(db, runId).find((a) => a.stage === "compose");
    const timeline = timelineFromArtifact(compose?.out as never);
    if (timeline === undefined) {
      throw new Error(`run ${runId}: no compose artifact — it never reached a timeline`);
    }
    return { runId, timeline, catalogue: catalogueOf(timeline) };
  },
});

/**
 * One line a shot: index, seconds, and the words spoken over it.
 *
 * A model asked to pick a shot needs to recognise it by what is said, not by an id
 * it cannot see — round three of the ops eval showed that naming a shot is what
 * separates an instruction a 7B can act on from one it guesses at.
 */
export function catalogueOf(timeline: Timeline): string {
  const seg = timeline.segments[0];
  if (seg === undefined) return "(no shots)";
  const secs = (ms: number): string => (ms / 1000).toFixed(1);
  return seg.shots
    .map((shot, i) => {
      const said = seg.captions
        .filter((c) => c.startMs >= shot.startMs && c.startMs < shot.startMs + shot.durationMs)
        .map((c) => c.text)
        .join(" ");
      return `${i}. ${secs(shot.startMs)}s–${secs(shot.startMs + shot.durationMs)}s ` +
        `(${secs(shot.durationMs)}s) "${said.trim() || "(silent)"}"`;
    })
    .join("\n");
}
