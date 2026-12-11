/**
 * A director turn you can watch, instead of eight seconds of nothing.
 *
 * `direct()` takes eight to eleven seconds and knows exactly what it is doing the
 * whole time — reads the film, stages an edit, is refused and tries again. The chat
 * blocked on all of it and then produced a finished card, so the one part a person
 * might find reassuring was the part they never saw.
 *
 * In memory on purpose. A turn is a conversation, not an artifact: it is seconds
 * long, worthless once resolved, and its tool calls are already durable in
 * `tool_calls` for anyone reading it back later.
 */
export interface LiveTurn {
  readonly turnId: string;
  readonly caller: string;
  status: "thinking" | "done";
  steps: string[];
  reply?: unknown;
  startedAt: number;
}

/** Enough for any session a person is watching; the durable copy is the table. */
const KEEP = 64;
const turns = new Map<string, LiveTurn>();

export function begin(turnId: string, caller: string): void {
  turns.set(turnId, { turnId, caller, status: "thinking", steps: [], startedAt: Date.now() });
  // Oldest first, since Map preserves insertion order. Holding every turn of a long
  // session is a leak whose only symptom is a slow server days later.
  while (turns.size > KEEP) {
    const oldest = turns.keys().next().value;
    if (oldest === undefined) break;
    turns.delete(oldest);
  }
}

/** Ignored for a turn nobody started: a stray step must not invent one. */
export function step(turnId: string, text: string): void {
  turns.get(turnId)?.steps.push(text);
}

export function finish(turnId: string, reply: unknown): void {
  const t = turns.get(turnId);
  if (t === undefined) return;
  t.status = "done";
  t.reply = reply;
}

export const get = (turnId: string): LiveTurn | undefined => turns.get(turnId);

/** What a tool call looks like to someone watching, rather than to a log. */
export function describeCall(tool: string, ok: boolean): string {
  const said: Record<string, string> = {
    read_timeline: "reading the film",
    check_film: "checking what is weak",
    probe_video: "looking at the rendered file",
    propose_edit: "staging the changes",
    render: "starting the render",
  };
  const base = said[tool] ?? tool;
  return ok ? base : `${base} — refused, trying again`;
}
