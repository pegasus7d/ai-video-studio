/**
 * A director turn you can watch, as it happens.
 *
 * A turn under loop v2 is minutes long with a render inside it, so the chat streams
 * it (plan 07 §4.6) instead of polling. This is the live half: the events a turn has
 * produced so far, and who is listening. The durable half is `tool_calls`, and the
 * stream may only say what those rows will say — `turn-events.ts` derives both from
 * the same function, so a reload shows the history the person watched.
 *
 * In memory on purpose: a live turn is worthless once resolved, and its rows are
 * already in the table for anyone reading it back later.
 */

/**
 * One thing that happened in a turn. Names and fields follow AG-UI's event schema
 * (`@ag-ui/core` 1.0.5, MIT; read, not a dependency): a subset, plus `ok`, `code`,
 * `durationMs`, `repaired` and `measure` on a result, which a refusal needs to be
 * readable and AG-UI has no field for.
 */
export type TurnEvent =
  | { readonly type: "RUN_STARTED"; readonly runId: string }
  | { readonly type: "REASONING_MESSAGE_CONTENT"; readonly messageId: string; readonly delta: string }
  | { readonly type: "TOOL_CALL_START"; readonly toolCallId: string; readonly toolCallName: string }
  | { readonly type: "TOOL_CALL_ARGS"; readonly toolCallId: string; readonly delta: string }
  | { readonly type: "TOOL_CALL_END"; readonly toolCallId: string }
  | {
      readonly type: "TOOL_CALL_RESULT"; readonly messageId: string; readonly toolCallId: string;
      readonly content: string; readonly ok: boolean; readonly code?: string; readonly durationMs: number;
      readonly repaired?: ReadonlyArray<string>; readonly measure?: number;
    }
  /** A call started a run: the chat embeds the existing run card for it. */
  | { readonly type: "CUSTOM"; readonly name: "run"; readonly value: { readonly runId: string } }
  | { readonly type: "RUN_FINISHED"; readonly runId: string; readonly result: unknown };

export interface LiveTurn {
  readonly turnId: string;
  readonly caller: string;
  readonly events: TurnEvent[];
}

/** Enough for any session a person is watching; the durable copy is the table. */
const KEEP = 64;
const turns = new Map<string, LiveTurn>();
const listeners = new Map<string, Set<(e: TurnEvent) => void>>();

export function begin(turnId: string, caller: string): void {
  turns.set(turnId, { turnId, caller, events: [{ type: "RUN_STARTED", runId: turnId }] });
  // Oldest first, since Map preserves insertion order. Holding every turn of a long
  // session is a leak whose only symptom is a slow server days later.
  while (turns.size > KEEP) {
    const oldest = turns.keys().next().value;
    if (oldest === undefined) break;
    turns.delete(oldest);
  }
}

/** Ignored for a turn nobody started: a stray event must not invent one. */
export function emit(turnId: string, event: TurnEvent): void {
  const t = turns.get(turnId);
  if (t === undefined) return;
  t.events.push(event);
  for (const f of listeners.get(turnId) ?? []) f(event);
}

export function subscribe(turnId: string, f: (e: TurnEvent) => void): () => void {
  const set = listeners.get(turnId) ?? new Set();
  set.add(f);
  listeners.set(turnId, set);
  return () => {
    set.delete(f);
    if (set.size === 0) listeners.delete(turnId);
  };
}

export const get = (turnId: string): LiveTurn | undefined => turns.get(turnId);
