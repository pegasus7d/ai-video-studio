import { spawn } from "node:child_process";
import { openSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Hono } from "hono";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, runById } from "@core/manifest.ts";
import { editNodesFor, putEditNode } from "@core/edit-store.ts";
import { foldLog } from "@core/edits.ts";
import { Edits } from "@core/edits.ts";
import { parseInstruction } from "@shared/edit-parse.ts";
import { hashJson } from "@core/hash.ts";
import { pathToNode, shotFacts, type TimelineLike } from "@api/edit-graph.ts";
import { argvForRedo } from "@api/render-command.ts";
import { allStages } from "@core/registry.ts";
import { topoSort } from "@pipeline/topo.ts";
import * as live from "@api/live.ts";

/**
 * The editor's HTTP surface: read a run's timeline, turn an instruction into a typed
 * edit, submit a re-render.
 *
 * Mounted separately because `server.ts` is already near the 200-line budget, and
 * because these three routes are one feature rather than part of the status view.
 */
const db = (): ReturnType<typeof createDb> => createDb(join("artifacts", "manifest.db"));

/**
 * A run's Timeline, from the compose artifact it USED.
 *
 * artifactsUsedBy rather than listRun: `artifacts.runId` records only which run first
 * created a row, so a run that reused its compose would report none.
 */
function timelineOf(runId: string): TimelineLike | undefined {
  const compose = artifactsUsedBy(db(), runId).find((a) => a.stage === "compose");
  const out = compose?.out as { timeline?: TimelineLike } | null;
  return out?.timeline;
}

export function editor(): Hono {
  const app = new Hono();

  app.get("/runs/:id/timeline", (c) => {
    const runId = c.req.param("id");
    const timeline = timelineOf(runId);
    if (timeline === undefined) return c.json({ error: "no timeline for that run" }, 404);
    const row = runById(db(), runId);
    return c.json({
      timeline,
      shots: shotFacts(timeline),
      edits: row?.edits === undefined ? {} : (JSON.parse(row.edits) as unknown),
    });
  });

  /**
   * Instruction -> typed edit. Deterministic only, for now: an instruction the parser
   * cannot handle comes back as `needsModel` rather than a guess, and the UI says so.
   */
  app.post("/runs/:id/edits/resolve", async (c) => {
    const runId = c.req.param("id");
    const body = await c.req.json().catch(() => ({})) as { instruction?: unknown };
    const instruction = typeof body.instruction === "string" ? body.instruction.trim() : "";
    if (instruction === "") return c.json({ error: "an instruction is required" }, 400);

    const timeline = timelineOf(runId);
    if (timeline === undefined) {
      // Not found is honest: without a Timeline there is nothing to resolve against.
      return live.get(runId) === undefined
        ? c.json({ error: "no such run" }, 404)
        : c.json({ error: "that run has no timeline yet" }, 409);
    }

    const op = parseInstruction(instruction, shotFacts(timeline));
    return op === undefined
      ? c.json({ needsModel: true, instruction })
      : c.json({ op, instruction, evidence: "deterministic" });
  });

  /** The whole history for a run, for a UI to draw the tree. */
  app.get("/runs/:id/edits/graph", (c) => {
    const rows = editNodesFor(db(), c.req.param("id"));
    const childCount = new Map<string, number>();
    for (const r of rows) {
      if (r.parentId === null) continue;
      childCount.set(r.parentId, (childCount.get(r.parentId) ?? 0) + 1);
    }
    return c.json({
      nodes: rows.map((r) => ({
        id: r.id, parent: r.parentId, instruction: r.instruction,
        op: JSON.parse(r.op) as unknown,
      })),
      branchPoints: [...childCount.entries()].filter(([, n]) => n > 1).map(([id]) => id),
    });
  });

  /**
   * Stage an instruction as a child of `parent`.
   *
   * The id is hash(parent, op), so a client that retries cannot fork history, and two
   * people making the same edit from the same point have made one edit.
   */
  app.post("/runs/:id/edits", async (c) => {
    const runId = c.req.param("id");
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const instruction = typeof body["instruction"] === "string" ? body["instruction"].trim() : "";
    if (instruction === "") return c.json({ error: "an instruction is required" }, 400);

    const timeline = timelineOf(runId);
    if (timeline === undefined) return c.json({ error: "no timeline for that run" }, 404);

    const op = parseInstruction(instruction, shotFacts(timeline));
    if (op === undefined) return c.json({ needsModel: true, instruction });

    const parent = typeof body["parent"] === "string" ? body["parent"] : undefined;
    const id = hashJson(parent === undefined ? { op } : { parent, op });
    putEditNode(db(), {
      id, rootRunId: runId,
      ...(parent === undefined ? {} : { parentId: parent }),
      op: JSON.stringify(op), instruction, createdAt: new Date(),
    });
    return c.json({ id, op, instruction, evidence: "deterministic" }, 201);
  });

  return app;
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
    parsed = Edits.safeParse(foldLog(pathToNode(rows, atNode)));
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
  const child = spawn("bun", argvForRedo({ fromRun, runId, editsPath }), {
    cwd: process.cwd(), detached: true,
    stdio: ["ignore", "ignore", openSync(join(workDir, "spawn.err"), "a")],
  });
  child.unref();
  return { status: 202, body: { runId } };
}
