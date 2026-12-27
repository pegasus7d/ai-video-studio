import type { Db } from "@core/db/client.ts";
import { messagesFor } from "@core/thread-store.ts";
import { endOfTurn } from "@api/turn-events.ts";

interface Standing { readonly runId?: string; readonly head?: string }

/**
 * The film a message is about. The page sends the thread's last RUN; one that was stopped,
 * failed or has not finished has no film, and then it is the last film before it, with
 * what was staged on that since: "render" said again renders the same edit.
 */
export function standingOn(db: Db, threadId: string | undefined, said: Standing, hasFilm: (runId: string) => boolean): Standing {
  if (threadId === undefined || (said.runId !== undefined && hasFilm(said.runId))) return said;
  let runId: string | undefined, head: string | undefined;
  for (const m of messagesFor(db, threadId)) {
    if (m.role === "you") continue;
    const p = JSON.parse(m.payload) as { kind?: string; runId?: string; turnId?: string; head?: string | null };
    if (p.kind === "run" && p.runId !== undefined && hasFilm(p.runId)) { runId = p.runId; head = undefined; }
    if (p.kind === "staged" || p.kind === "head") head = p.head ?? undefined;
    if (p.kind === "thinking" && p.turnId !== undefined) head = endOfTurn(db, p.turnId).head ?? head;
  }
  if (runId === undefined) return said;
  const at = said.head ?? head;
  return { runId, ...(at === undefined ? {} : { head: at }) };
}
