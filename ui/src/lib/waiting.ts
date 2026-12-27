import type { Turn } from "@/lib/chat-types";

const GIVE_UP_MS = 10 * 60_000;

/**
 * What to show while the last message has no answer; undefined when nothing is owed. `on` is
 * whether one can still come. Read from the turns, so a reloaded page waits like the one that sent it.
 */
export function waitingFor(turns: ReadonlyArray<Turn>, now: number): { on: boolean; says: string } | undefined {
  const last = turns.at(-1);
  if (last?.role !== "you") return undefined;
  if (now - (last.at ?? now) > GIVE_UP_MS) return { on: false, says: "No answer came to this. Send it again." };
  const n = (last.attachments ?? []).filter((a) => a.kind === "image").length;
  return { on: true, says: n === 0 ? "Working on it." : `Looking at your ${n === 1 ? "picture" : `${n} pictures`} — about 35 seconds each, longer when the Mac is busy.` };
}
