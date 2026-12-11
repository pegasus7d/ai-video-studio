import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, latestRun, stageRunsFor } from "@core/manifest.ts";
import { llmCallsFor } from "@core/llm-log.ts";
import { runById } from "@core/manifest.ts";
import { timelineFromArtifact } from "@core/timeline-read.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import { probeFile } from "@shared/video-probe.ts";
import { explainRun, type RunFacts } from "@cli/explain.ts";

/**
 * `avs explain [--run <id>]` — why this film looks the way it does.
 *
 * Gathering only. The shaping is `explain.ts`, which is pure, so what a person reads
 * can be tested without a database.
 */
export async function explainCommand(flags: Record<string, string>): Promise<number> {
  const db = createDb(join("artifacts", "manifest.db"));
  const runId = flags["run"] ?? latestRun(db);
  if (runId === undefined) {
    process.stderr.write("no runs recorded yet\n");
    return 2;
  }

  const run = runById(db, runId);
  const used = artifactsUsedBy(db, runId);
  const timeline = timelineFromArtifact(
    used.find((a) => a.stage === "compose")?.out as never,
  );

  const render = used.find((a) => a.stage === "render");
  const videoPath = (render?.out as { videoPath?: string } | null)?.videoPath;
  let video: RunFacts["video"];
  if (videoPath !== undefined) {
    try {
      const p = await probeFile(videoPath);
      video = { durationMs: p.durationMs, width: p.width, height: p.height };
    } catch {
      // A file the manifest knows about and ffprobe cannot read is itself worth
      // seeing: "no video" is the honest line, not a crash.
      video = undefined;
    }
  }

  process.stdout.write(explainRun({
    runId,
    topic: run?.topic ?? "(not recorded)",
    profileId: run?.profileId ?? "(not recorded)",
    // The brief's notes live in run.log rather than the manifest; what IS in the
    // manifest is the era's own call, which the list of calls below shows.
    notes: [],
    calls: llmCallsFor(db, runId).map((c) => ({
      stage: c.stage, purpose: c.purpose, model: c.model, durationMs: c.durationMs,
      instructionHash: c.instructionHash, promptHash: c.promptHash,
    })),
    stages: stageRunsFor(db, runId).map((s) => ({
      stage: s.stage, providerId: s.providerId,
      produced: s.produced, reused: s.reused, durationMs: s.durationMs,
    })),
    findings: timeline === undefined ? [] : checkTimeline(timeline).map((x) => ({
      level: x.level, rule: x.rule, message: x.message,
    })),
    video,
  }));
  return 0;
}
