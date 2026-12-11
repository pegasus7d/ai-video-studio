import { asc, eq } from "drizzle-orm";
import type { Db } from "@core/db/client.ts";
import { toolCalls } from "@core/db/tool-schema.ts";

/**
 * Writing and reading a director's turn.
 *
 * `args` and `result` are JSON text in the table and values at this boundary, so a
 * caller never has to remember to stringify — the one place that forgets is the one
 * that writes `[object Object]` into a trace nobody can read afterwards.
 */
export interface ToolCallIn {
  readonly turnId: string;
  readonly seq: number;
  readonly tool: string;
  readonly caller: string;
  readonly args: unknown;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly code?: string;
  readonly detail?: string;
  readonly durationMs: number;
}

export interface ToolCall extends Omit<ToolCallIn, "args" | "result"> {
  readonly args: unknown;
  readonly result?: unknown;
  readonly createdAt: Date;
}

export function putToolCall(db: Db, call: ToolCallIn): void {
  db.insert(toolCalls).values({
    turnId: call.turnId,
    seq: call.seq,
    tool: call.tool,
    caller: call.caller,
    args: JSON.stringify(call.args),
    ok: call.ok,
    result: call.result === undefined ? null : JSON.stringify(call.result),
    code: call.code ?? null,
    detail: call.detail ?? null,
    durationMs: call.durationMs,
    createdAt: new Date(),
  }).onConflictDoNothing().run();
}

/**
 * The next free position in a turn.
 *
 * A turn can span several requests — a host agent calls `check_film`, reads it,
 * then calls `propose_edit` — so the sequence belongs to the TURN, not to whoever
 * is counting locally. Three calls that each started at zero wrote one row and
 * silently lost two, because (turn_id, seq) is the key and the insert ignores a
 * conflict. Silent loss in a trace is the worst kind: the log looks fine.
 */
export function nextSeq(db: Db, turnId: string): number {
  return db.select().from(toolCalls).where(eq(toolCalls.turnId, turnId)).all().length;
}

export function toolCallsFor(db: Db, turnId: string): ToolCall[] {
  return db.select().from(toolCalls)
    .where(eq(toolCalls.turnId, turnId))
    .orderBy(asc(toolCalls.seq))
    .all()
    .map((r) => ({
      turnId: r.turnId,
      seq: r.seq,
      tool: r.tool,
      caller: r.caller,
      args: JSON.parse(r.args) as unknown,
      ok: r.ok,
      ...(r.result === null ? {} : { result: JSON.parse(r.result) as unknown }),
      ...(r.code === null ? {} : { code: r.code }),
      ...(r.detail === null ? {} : { detail: r.detail }),
      durationMs: r.durationMs,
      createdAt: r.createdAt,
    }));
}
