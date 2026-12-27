import { spawn } from "node:child_process";
import { openSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createDb } from "@core/db/client.ts";
import { runById } from "@core/manifest.ts";
import { editNodesFor } from "@core/edit-store.ts";
import { Edits, foldLog, type EditOp } from "@core/edits.ts";
import { mergeEdits } from "@core/merge-edits.ts";
import { pathToNode } from "@api/edit-graph.ts";
import { argvForRedo } from "@api/render-command.ts";
import { allStages } from "@core/registry.ts";
import { topoSort } from "@pipeline/topo.ts";
import * as live from "@api/live.ts";
import { follow } from "@api/supervise.ts";

const db = (): ReturnType<typeof createDb> => createDb(join("artifacts", "manifest.db"));

/** The edits `fromRun` was itself rendered with, then `log`: compose folds from the film as first made. */
export function editsBefore(d: ReturnType<typeof createDb>, fromRun: string, ...log: EditOp[]): Edits {
  return mergeEdits(Edits.parse(JSON.parse(runById(d, fromRun)?.edits ?? "{}")), foldLog(log));
}

/**
 * Submit a re-render of `fromRun` with `edits`.
 *
 * Job submission, not a resource create: a render is minutes, so this answers with an
 * id and the work is watched over SSE like any other run.
 */
export async function submitEdit(
  fromRun: string,
  rawEdits: unknown,
  atNode?: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  // A malformed payload is a client error whether or not the run exists, and checking
  // it costs no database hit — so it is refused before anything is looked up.
  if (atNode === undefined) {
    const check = Edits.safeParse(rawEdits);
    if (!check.success) {
      return { status: 400, body: { error: check.error.issues[0]?.message ?? "invalid edits" } };
    }
  }
  if (runById(db(), fromRun) === undefined) {
    return { status: 404, body: { error: `no run ${fromRun}` } };
  }

  // Rendering is requested by NODE where possible: the server folds the path itself,
  // so a client cannot submit a document that corresponds to no history, and the run
  // row records which point of the graph produced the video.
  let parsed;
  if (atNode !== undefined) {
    const rows = editNodesFor(db(), fromRun);
    if (!rows.some((r) => r.id === atNode)) {
      return { status: 404, body: { error: `no edit node ${atNode}` } };
    }
    parsed = Edits.safeParse(editsBefore(db(), fromRun, ...pathToNode(rows, atNode)));
  } else {
    parsed = Edits.safeParse(rawEdits);
  }
  if (!parsed.success) {
    return { status: 400, body: { error: parsed.error.issues[0]?.message ?? "invalid edits" } };
  }

  const runId = `run_${Date.now().toString(36)}`;
  const workDir = resolve("runs", runId);
  await mkdir(workDir, { recursive: true });
  const editsPath = join(workDir, "edits.json");
  await writeFile(editsPath, JSON.stringify(parsed.data));

  live.begin(runId, topoSort(allStages()).map((s) => s.kind));
  // stderr to a file, not /dev/null: a child that dies before writing its own
  // run.log otherwise leaves no trace at all.
  const child = spawn("bun", argvForRedo({ fromRun, runId, editsPath, ...(atNode === undefined ? {} : { atNode }) }), {
    cwd: process.cwd(), detached: true,
    stdio: ["ignore", "ignore", openSync(join(workDir, "spawn.err"), "a")],
  });
  child.unref();
  // Tail its log like any run. Without this an edit's re-render sat on "running"
  // forever: the view never saw run:end, so the chat and every waiter hung.
  void follow(runId);
  return { status: 202, body: { runId } };
}
