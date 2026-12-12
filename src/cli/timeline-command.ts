import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, latestRun, runById, stageRunsFor } from "@core/manifest.ts";
import { llmCallsFor } from "@core/llm-log.ts";
import { toolCallsFor, toolCallsForRun, type ToolCall } from "@core/tool-log.ts";
import { editNodesFor } from "@core/edit-store.ts";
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

  // Why this run exists: the node it rendered, and the turn that staged that node.
  const node = run === undefined || run.fromNode === ""
    ? undefined
    : editNodesFor(db, run.fromRun).find((n) => n.id === run.fromNode);
  const originTurn = node?.turnId ?? undefined;
  // A call can come back from both queries (the origin turn may also name this run).
  const unique = new Map<string, ToolCall>();
  for (const c of [...toolCallsForRun(db, runId), ...(originTurn === undefined ? [] : toolCallsFor(db, originTurn))]) {
    unique.set(`${c.turnId}/${c.seq}`, c);
  }
  const turns = [...unique.values()].map((c) => ({
      turnId: c.turnId, seq: c.seq, tool: c.tool, caller: c.caller, ok: c.ok,
      ...(c.code === undefined ? {} : { code: c.code }),
      ...(c.detail === undefined ? {} : { detail: c.detail }),
      ...(c.repaired === undefined ? {} : { repaired: c.repaired }),
      ...(c.measure === undefined ? {} : { measure: c.measure }),
      durationMs: c.durationMs, endedAt: ms(c.createdAt),
    }));
  const firstStage = Math.min(...stages.map((s) => ms(s.startedAt)));

  process.stdout.write(renderTimeline({
    runId,
    topic: run?.topic ?? "(not recorded)",
    profileId: run?.profileId ?? "(not recorded)",
    startedAt: run === undefined ? firstStage : ms(run.startedAt),
    turns,
    ...(run === undefined || run.fromRun === "" ? {} : {
      origin: {
        fromRun: run.fromRun, fromNode: run.fromNode,
        ...(node === undefined ? {} : { instruction: node.instruction, evidence: node.evidence, turnId: node.turnId }),
      },
    }),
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
