import { join } from "node:path";
import { Hono } from "hono";
import { createDb } from "@core/db/client.ts";
import { isFootage } from "@core/timeline-read.ts";
import { captionsOf, filmOf, timelineOf } from "@api/film-of.ts";
import { clipCatalogue } from "@shared/clip-catalogue.ts";
import { runById } from "@core/manifest.ts";
import { editId, editNodesFor, putEditNode } from "@core/edit-store.ts";
import { parseInstruction } from "@shared/edit-parse.ts";
import { checkOp } from "@shared/edit-check.ts";
import { shotFacts } from "@api/edit-graph.ts";
import * as live from "@api/live.ts";
import { downgrade } from "@core/timeline-upgrade.ts";
import { checkTimeline, timelineRules } from "@shared/film-check/timeline.ts";
import { evidenceOf } from "@shared/film-check/rules.ts";
import { checkFootage, FOOTAGE_RULES } from "@shared/film-check/footage.ts";
import { TimelineV1 } from "@core/timeline.ts";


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

export function editor(): Hono {
  const app = new Hono();

  /**
   * What is weak about this film, as numbers.
   *
   * Recomputed from the compose artifact on every request rather than stored:
   * a finding is a function of the timeline, the timeline is content-addressed,
   * and a stored report could disagree with the film it describes.
   */
  app.get("/runs/:id/film-check", (c) => {
    const film = filmOf(c.req.param("id"));
    if (film === undefined) return c.json({ error: "no timeline for that run" }, 404);
    if (isFootage(film)) {
      const findings = checkFootage(film);
      return c.json({ findings, evidence: evidenceOf(FOOTAGE_RULES, findings) });
    }
    const drawn = captionsOf(c.req.param("id")) === "on";
    const findings = checkTimeline(TimelineV1.parse(downgrade(film)), drawn);
    return c.json({ findings, evidence: evidenceOf(timelineRules(drawn), findings) });
  });

  app.get("/runs/:id/timeline", (c) => {
    const runId = c.req.param("id");
    const film = filmOf(runId);
    const row = runById(db(), runId);
    const edits = row?.edits === undefined ? {} : (JSON.parse(row.edits) as unknown);
    // A footage film: the clips by stable id, which is what the cutter and its ops name.
    if (film !== undefined && isFootage(film)) return c.json({ timeline: film, shots: [], clips: clipCatalogue(film).split("\n"), edits });
    const timeline = timelineOf(runId);
    if (timeline === undefined) return c.json({ error: "no timeline for that run" }, 404);
    return c.json({
      timeline,
      shots: shotFacts(timeline),
      edits,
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

    // A footage film has no deterministic parser: clip ops come from the cutter (S7).
    const footage = filmOf(runId);
    if (footage !== undefined && isFootage(footage)) return c.json({ needsModel: true, instruction });
    const timeline = timelineOf(runId);
    if (timeline === undefined) {
      // Not found is honest: without a Timeline there is nothing to resolve against.
      return live.get(runId) === undefined
        ? c.json({ error: "no such run" }, 404)
        : c.json({ error: "that run has no timeline yet" }, 409);
    }

    const facts = shotFacts(timeline);
    const op = parseInstruction(instruction, facts);
    if (op === undefined) return c.json({ needsModel: true, instruction });

    // Refused here, not at compose time. Telling someone an edit worked and failing
    // after they press Render is the worst order to discover this in.
    const refusal = checkOp(op, facts);
    return refusal === undefined
      ? c.json({ ops: [op], instruction, evidence: "deterministic" })
      : c.json({ refused: refusal, instruction }, 422);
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
   * The id is hash(run or parent, op), so a client that retries cannot fork history, and two
   * people making the same edit from the same point have made one edit.
   */
  app.post("/runs/:id/edits", async (c) => {
    const runId = c.req.param("id");
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const instruction = typeof body["instruction"] === "string" ? body["instruction"].trim() : "";
    if (instruction === "") return c.json({ error: "an instruction is required" }, 400);

    // A footage film has no deterministic parser: clip ops come from the cutter (S7).
    const footage = filmOf(runId);
    if (footage !== undefined && isFootage(footage)) return c.json({ needsModel: true, instruction });
    const timeline = timelineOf(runId);
    if (timeline === undefined) return c.json({ error: "no timeline for that run" }, 404);

    // One instruction can mean several edits. Deterministic parsing produces exactly
    // one; the model half will produce a set — "make it punchier" is not one op — so
    // the shape is a list from here down and the UI is built against it.
    const facts = shotFacts(timeline);
    const op = parseInstruction(instruction, facts);
    const ops = op === undefined ? [] : [op];
    if (ops.length === 0) return c.json({ needsModel: true, instruction });

    // Nothing unapplicable is ever written to the history: a node that cannot render
    // is a branch nobody can stand on.
    for (const each of ops) {
      const refusal = checkOp(each, facts);
      if (refusal !== undefined) return c.json({ refused: refusal, instruction }, 422);
    }

    // Committed as a CHAIN sharing one instruction, so undo steps back through part
    // of an intent rather than all of it.
    let parent = typeof body["parent"] === "string" ? body["parent"] : undefined;
    const nodes = [];
    for (const each of ops) {
      const id = editId(runId, parent, each);
      putEditNode(db(), {
        id, rootRunId: runId,
        ...(parent === undefined ? {} : { parentId: parent }),
        op: JSON.stringify(each), instruction,
        // Written, not merely returned. Once a model tier exists this is how you
        // tell a regex's op from a 7B's guess when a video comes out wrong.
        evidence: "deterministic",
        createdAt: new Date(),
      });
      nodes.push({ id, op: each });
      parent = id;
    }
    return c.json({ nodes, head: parent, instruction, evidence: "deterministic" }, 201);
  });

  return app;
}
