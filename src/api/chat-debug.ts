import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { chatLink } from "@core/chat-link.ts";
import type { Db } from "@core/db/client.ts";
import { threads } from "@core/db/chat-schema.ts";
import { runById } from "@core/manifest.ts";
import { llmCallsFor } from "@core/llm-log.ts";
import { messagesFor } from "@core/thread-store.ts";
import { toolCallsForRun } from "@core/tool-log.ts";
import { probeFile } from "@shared/video-probe.ts";
import * as live from "@api/live.ts";
import { applyLog } from "@api/run-log-parse.ts";
import { uploadsFor } from "@api/upload-store.ts";
import { eq } from "drizzle-orm";

/**
 * Everything one chat did, as facts: `avs chat` prints them, GET /api/threads/:id/debug
 * serves them. Gathering only — the reading is `cli/chat-report.ts`, the judging is
 * `problemsOf` below.
 *
 * A run's stages come from the same fold GET /api/runs/:id serves (`live` over
 * run.log), so the debugger can never disagree with what the page showed.
 */
export interface ChatTurn {
  seq: number; role: string; text?: string; attachments: string[];
  kind?: string; reason?: string; runId?: string; topic?: string; shape?: string; animate?: string;
  /** On a last message with no reply: how long ago it was sent. */
  waitedMs?: number;
}
interface ChatRunStage {
  stage: string; providerId: string; status: string; planned: number; produced: number;
  reused: number; failed: number; durationMs?: number; errors: string[]; notes: string[];
}
export interface ChatRun {
  runId: string; profile: string; animate: string;
  status: "running" | "done" | "failed" | "interrupted" | "no log";
  stages: ChatRunStage[]; modelCalls: number;
  failedTools: Array<{ tool: string; code?: string; detail?: string }>;
  outputs: Array<{ path: string; exists: boolean; durationMs?: number }>;
}
export interface ChatFacts {
  chat: { id: string; title: string; link: string; createdAt: number; updatedAt: number; deleted: boolean };
  turns: ChatTurn[]; runs: ChatRun[]; problems: string[];
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

function turnOf(m: { seq: number; role: string; payload: string }): ChatTurn {
  const p = JSON.parse(m.payload) as Record<string, unknown>;
  const atts = Array.isArray(p["attachments"]) ? p["attachments"] as Array<{ name?: unknown }> : [];
  const pick = { text: str(p["text"]), kind: str(p["kind"]), reason: str(p["reason"]) ?? str(p["error"]),
    runId: str(p["runId"]), topic: str(p["topic"]), shape: str(p["shape"]), animate: str(p["animate"]) };
  return {
    seq: m.seq, role: m.role, attachments: atts.map((a) => str(a.name)).filter((n) => n !== undefined),
    ...Object.fromEntries(Object.entries(pick).filter(([, v]) => v !== undefined)),
  };
}

/** The API's own view of a run, or the same fold replayed from its log if this process never saw it. */
function viewOf(runId: string, logPath: string, stages: ReadonlyArray<string>): live.RunView | undefined {
  const seen = live.get(runId);
  if (seen !== undefined) return seen;
  if (!existsSync(logPath)) return undefined;
  live.begin(runId, stages);
  applyLog(runId, readFileSync(logPath, "utf8"));
  const view = live.get(runId);
  live.forget(runId);
  return view;
}

async function runOf(db: Db, runId: string, o: GatherOpts): Promise<ChatRun> {
  const logPath = join(o.runsRoot, runId, "run.log");
  const view = viewOf(runId, logPath, o.stages);
  const row = runById(db, runId);
  // A log that never ended and has been quiet past the supervisor's grace is a dead run.
  const quiet = existsSync(logPath) && (o.now ?? Date.now()) - statSync(logPath).mtimeMs > 120_000;
  const status = view === undefined ? "no log" : view.status === "running" && quiet ? "interrupted" : view.status;
  const outputs = await Promise.all((view?.outputs ?? []).map(async (path) => {
    if (!existsSync(path)) return { path, exists: false };
    const ms = await probeFile(path).then((p) => p.durationMs, () => undefined);
    return { path, exists: true, ...(ms === undefined ? {} : { durationMs: ms }) };
  }));
  return {
    runId, profile: row?.profileId ?? "(not recorded)", animate: row?.animate ?? "", status,
    stages: (view?.stages ?? []).filter((s) => s.status !== "pending").map((s) => ({
      stage: s.stage, providerId: s.providerId, status: s.status, planned: s.units,
      produced: s.completed, reused: s.reused, failed: s.errors.length, errors: s.errors, notes: s.notes,
      ...(s.startedAt === undefined || s.endedAt === undefined ? {} : { durationMs: s.endedAt - s.startedAt }),
    })),
    modelCalls: llmCallsFor(db, runId).length,
    failedTools: toolCallsForRun(db, runId).filter((c) => !c.ok).map((c) => ({
      tool: c.tool, ...(c.code === undefined ? {} : { code: c.code }), ...(c.detail === undefined ? {} : { detail: c.detail }),
    })),
    outputs,
  };
}

interface GatherOpts { runsRoot: string; stages: ReadonlyArray<string>; now?: number }

export async function gatherChat(db: Db, threadId: string, o: GatherOpts): Promise<ChatFacts | undefined> {
  const t = db.select().from(threads).where(eq(threads.id, threadId)).get();
  if (t === undefined) return undefined;
  const said = messagesFor(db, threadId);
  const turns = said.map(turnOf);
  const [last, lastTurn] = [said.at(-1), turns.at(-1)];
  if (last?.role === "you" && lastTurn !== undefined) lastTurn.waitedMs = (o.now ?? Date.now()) - last.createdAt.getTime();
  const started = [...new Set(turns.filter((x) => x.kind === "run" && x.runId !== undefined).map((x) => x.runId as string))];
  const runs = await Promise.all(started.map((id) => runOf(db, id, o)));
  const uploaded = new Set(uploadsFor(db, threadId).map((u) => u.name));
  return {
    chat: { id: t.id, title: t.title, link: chatLink(t.id), createdAt: t.createdAt.getTime(),
      updatedAt: t.updatedAt.getTime(), deleted: t.deletedAt !== null },
    turns, runs, problems: problemsOf(turns, runs, uploaded),
  };
}

/**
 * What is wrong with a chat, one line each, worst-first by kind. Pure.
 *
 * The attachment check exists because of 404 thumbnails: a message named files that
 * were never uploads of ITS thread, so the chips pointed at nothing.
 */
export function problemsOf(
  turns: ReadonlyArray<ChatTurn>, runs: ReadonlyArray<ChatRun>, uploaded: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  for (const r of runs) {
    if (r.status === "failed" || r.status === "interrupted") out.push(`${r.runId} ${r.status}`);
    if (r.status === "no log") out.push(`${r.runId} has no runs/${r.runId}/run.log — it never started`);
    for (const s of r.stages) for (const e of s.errors) out.push(`${r.runId} stage ${s.stage}: ${e}`);
    for (const o of r.outputs) if (!o.exists) out.push(`${r.runId} output missing on disk: ${o.path}`);
  }
  for (const t of turns) {
    if (t.waitedMs !== undefined) out.push(`turn ${t.seq} has no reply yet, ${Math.round(t.waitedMs / 1000)} s after it was sent`);
    if (t.kind === "refused") out.push(`turn ${t.seq} refused: ${t.reason ?? "(no reason recorded)"}`);
    for (const a of t.attachments) {
      if (!uploaded.has(a)) out.push(`turn ${t.seq} names attachment ${a}, which is not an upload of this thread`);
    }
  }
  return out;
}
