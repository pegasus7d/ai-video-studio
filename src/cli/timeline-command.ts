import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, latestRun, runById, stageRunsFor } from "@core/manifest.ts";
import { llmCallsFor } from "@core/llm-log.ts";
import { renderTimeline } from "@cli/timeline.ts";

/**
 * `avs timeline [--run <id>] [--failed] [--json]` — one run, step by step.
 *
 * Gathering only; the shaping is `timeline.ts`, which is pure and tested without a
 * database.
 */
export function timelineCommand(flags: Record<string, string>): number {
  const db = createDb(join("artifacts", "manifest.db"));
  const runId = flags["run"] ?? latestRun(db);
  if (runId === undefined) {
    process.stderr.write("no runs recorded yet\n");
    return 2;
  }
  const run = runById(db, runId);
  const stages = stageRunsFor(db, runId);
  const ms = (d: Date): number => d.getTime();
  const firstStage = Math.min(...stages.map((s) => ms(s.startedAt)));

  process.stdout.write(renderTimeline({
    runId,
    topic: run?.topic ?? "(not recorded)",
    profileId: run?.profileId ?? "(not recorded)",
    startedAt: run === undefined ? firstStage : ms(run.startedAt),
    stages: stages.map((s) => ({ ...s, startedAt: ms(s.startedAt) })),
    units: artifactsUsedBy(db, runId).map((a) => ({
      stage: a.stage, unitId: a.unitId, providerId: a.providerId, ok: a.status === "ok",
      reused: a.reused, durationMs: a.durationMs, endedAt: ms(a.createdAt), error: a.error,
    })),
    calls: llmCallsFor(db, runId).map((c) => ({
      stage: c.stage, unitId: c.unitId, purpose: c.purpose, model: c.model, seq: c.seq,
      durationMs: c.durationMs, endedAt: ms(c.createdAt),
    })),
  }, { failedOnly: flags["failed"] !== undefined, json: flags["json"] !== undefined }));
  return 0;
}
