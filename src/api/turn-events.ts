import type { Db } from "@core/db/client.ts";
import type { ToolCallRecord } from "@core/tool.ts";
import { nextSeq, putToolCall, toolCallsFor, type ToolCallIn } from "@core/tool-log.ts";
import { emit, type TurnEvent } from "@api/director-turns.ts";

/**
 * A `tool_calls` row as stream events, and the recorder that writes one and sends
 * the other.
 *
 * One function, `eventsOf`, turns a row into events; the live stream and a reload
 * both go through it, so they cannot disagree (the `stream` gate: replayed equals
 * streamed). The live side only gets to send the head of a call early — its why,
 * name and args, the moment the model has chosen — and those come from the same
 * values the row is written from.
 */

/** The pseudo-tool a turn's final answer is recorded as, so a reload can show it. */
export const REPLY = "reply";

/** How a turn ended, for a thread read back: where it left the film, or in one line why it did not. */
export function endOfTurn(db: Db, turnId: string): { head?: string; ended?: string; reason?: string } {
  const r = toolCallsFor(db, turnId).find((c) => c.tool === REPLY)?.result as { kind?: string; head?: string; reason?: string; question?: string } | undefined;
  if (r?.kind === undefined) return {};
  const reason = r.reason ?? r.question;
  return { ended: r.kind, ...(r.kind === "staged" && r.head !== undefined ? { head: r.head } : {}), ...(reason === undefined ? {} : { reason }) };
}

type Head = Pick<ToolCallIn, "turnId" | "seq" | "tool" | "args" | "why">;
const idOf = (r: Pick<ToolCallIn, "turnId" | "seq">): string => `${r.turnId}#${r.seq}`;

export function headOf(r: Head): TurnEvent[] {
  if (r.tool === REPLY) return [];
  const id = idOf(r);
  return [
    ...(r.why === undefined ? [] : [{ type: "REASONING_MESSAGE_CONTENT", messageId: `${id}/why`, delta: r.why } as const]),
    { type: "TOOL_CALL_START", toolCallId: id, toolCallName: r.tool },
    { type: "TOOL_CALL_ARGS", toolCallId: id, delta: JSON.stringify(r.args) },
  ];
}

export function tailOf(r: ToolCallIn): TurnEvent[] {
  if (r.tool === REPLY) return [{ type: "RUN_FINISHED", runId: r.turnId, result: r.result }];
  const id = idOf(r);
  const started = startedRun(r.result);
  return [
    { type: "TOOL_CALL_END", toolCallId: id },
    {
      type: "TOOL_CALL_RESULT", messageId: `${id}/result`, toolCallId: id,
      content: r.ok ? JSON.stringify(r.result ?? null) : r.detail ?? "",
      ok: r.ok, durationMs: r.durationMs,
      ...(r.code === undefined ? {} : { code: r.code }),
      ...(r.repaired === undefined ? {} : { repaired: r.repaired }),
      ...(r.measure === undefined ? {} : { measure: r.measure }),
    },
    // The run a call STARTED, not the one it was pointed at: every edit names the run
    // it edits, and a card for that on every row would be noise.
    ...(started === undefined ? [] : [{ type: "CUSTOM", name: "run", value: { runId: started } } as const]),
  ];
}

export const eventsOf = (r: ToolCallIn): TurnEvent[] => [...headOf(r), ...tailOf(r)];

/** A turn from its rows alone: what a reload, or a restarted server, shows. */
export function replay(turnId: string, rows: ReadonlyArray<ToolCallIn>): TurnEvent[] {
  const events: TurnEvent[] = [{ type: "RUN_STARTED", runId: turnId }, ...rows.flatMap(eventsOf)];
  // No reply row: the server stopped mid-turn, or the turn predates S10. Said, not
  // left as a stream that ends without an answer and a card that spins forever.
  return rows.some((r) => r.tool === REPLY) ? events : [...events, {
    type: "RUN_FINISHED", runId: turnId,
    result: { kind: "refused", reason: "This turn's answer was not kept — the server stopped during it, or it is older than the record." },
  }];
}

function startedRun(result: unknown): string | undefined {
  const v = typeof result === "object" && result !== null ? (result as Record<string, unknown>)["runId"] : undefined;
  return typeof v === "string" && v !== "" ? v : undefined;
}

/**
 * The hooks `direct()` is given for one watched turn: each call written as a row and
 * sent as events, and `close` for the final answer. A call announced by `onStart`
 * sends its head at once and its tail when it lands; any other row (a refusal the
 * loop records itself, a `look`) is sent whole.
 */
export function recorder(db: Db, turnId: string, caller: string) {
  let seq = nextSeq(db, turnId);
  let opened = false;
  const write = (rec: ToolCallRecord | ToolCallIn): void => {
    const row: ToolCallIn = { ...rec, turnId, seq };
    putToolCall(db, row);
    for (const e of opened ? tailOf(row) : eventsOf(row)) emit(turnId, e);
    opened = false;
    seq += 1;
  };
  return {
    onStart: (c: { readonly tool: string; readonly args: unknown; readonly why?: string }): void => {
      for (const e of headOf({ ...c, turnId, seq })) emit(turnId, e);
      opened = true;
    },
    onCall: (c: ToolCallRecord): void => write(c),
    close: (reply: unknown): void => write({
      tool: REPLY, caller, args: {}, durationMs: 0, result: reply,
      ok: (reply as { kind?: unknown } | null)?.kind !== "refused",
    }),
  };
}
