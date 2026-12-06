import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Hono } from "hono";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, runById } from "@core/manifest.ts";
import { Edits } from "@core/edits.ts";
import { parseInstruction, type ShotFacts } from "@shared/edit-parse.ts";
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
interface TimelineLike {
  segments: Array<{
    shots: Array<{ id: string; startMs: number; durationMs: number; assetId: string }>;
    captions: Array<{ text: string; startMs: number; endMs: number }>;
  }>;
  assets: Record<string, string>;
}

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

/** Shots with the caption words that fall inside them — what the parser needs. */
export function shotFacts(timeline: TimelineLike): ShotFacts[] {
  const seg = timeline.segments[0];
  if (seg === undefined) return [];
  return seg.shots.map((s) => ({
    id: s.id,
    startMs: s.startMs,
    durationMs: s.durationMs,
    cues: seg.captions
      .filter((c) => c.startMs >= s.startMs && c.startMs < s.startMs + s.durationMs)
      .map((c) => c.text),
  }));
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
): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsed = Edits.safeParse(rawEdits);
  if (!parsed.success) {
    return { status: 400, body: { error: parsed.error.issues[0]?.message ?? "invalid edits" } };
  }
  if (runById(db(), fromRun) === undefined) {
    return { status: 404, body: { error: `no run ${fromRun}` } };
  }

  const runId = `run_${Date.now().toString(36)}`;
  const workDir = resolve("runs", runId);
  await mkdir(workDir, { recursive: true });
  const editsPath = join(workDir, "edits.json");
  await writeFile(editsPath, JSON.stringify(parsed.data));

  live.begin(runId, topoSort(allStages()).map((s) => s.kind));
  const child = spawn("bun", argvForRedo({ fromRun, runId, editsPath }), {
    cwd: process.cwd(), detached: true, stdio: "ignore",
  });
  child.unref();
  return { status: 202, body: { runId } };
}
