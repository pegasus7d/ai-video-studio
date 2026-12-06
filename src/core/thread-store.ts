import { asc, desc, eq, isNull, max } from "drizzle-orm";
import type { Db } from "@core/db/client.ts";
import { messages, threads, type Message, type Thread } from "@core/db/chat-schema.ts";

/** Reading and writing conversations. Append-only: a message is never edited. */
export function createThread(db: Db, title: string): string {
  const id = `thr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date();
  db.insert(threads).values({ id, title, createdAt: now, updatedAt: now }).run();
  return id;
}

/**
 * Conversations that were actually had, newest first.
 *
 * A thread is created when the page opens, before the first word is typed, so
 * listing every row would litter a person's history with the times they looked and
 * left. Only threads with a message in them are history. Deleted ones are gone from
 * here and nowhere else — see `deleteThread`.
 */
export function listThreads(db: Db, limit = 50): Thread[] {
  const spokenIn = new Set(db.select({ id: messages.threadId }).from(messages).all()
    .map((m) => m.id));
  return db.select().from(threads).where(isNull(threads.deletedAt))
    .orderBy(desc(threads.updatedAt)).limit(limit).all()
    .filter((t) => spokenIn.has(t.id));
}

/**
 * A blank title is refused rather than stored: the empty string already means
 * "not named yet", and the chat route fills that in from the first thing asked.
 * Renaming to nothing would hand the row back to the machine to name.
 */
export function renameThread(db: Db, id: string, title: string): void {
  const next = title.trim();
  if (next === "") return;
  db.update(threads).set({ title: next }).where(eq(threads.id, id)).run();
}

/** Remove a conversation from the rail. Its messages stay — they are the tombstone. */
export function deleteThread(db: Db, id: string, at: Date = new Date()): void {
  db.update(threads).set({ deletedAt: at }).where(eq(threads.id, id)).run();
}

/** For tests and for ordering; production callers get this via appendMessage. */
export function touchThread(db: Db, id: string, at: Date = new Date()): void {
  db.update(threads).set({ updatedAt: at }).where(eq(threads.id, id)).run();
}

export interface NewMessage {
  readonly threadId: string;
  readonly role: string;
  readonly payload: string;
}

export function appendMessage(db: Db, m: NewMessage): number {
  // Next seq from the table rather than a counter in memory: two tabs on one thread
  // would otherwise both write seq 4.
  const [row] = db.select({ top: max(messages.seq) }).from(messages)
    .where(eq(messages.threadId, m.threadId)).all();
  const seq = (row?.top ?? -1) + 1;
  const now = new Date();
  db.insert(messages).values({ ...m, seq, createdAt: now }).run();
  touchThread(db, m.threadId, now);
  return seq;
}

export function messagesFor(db: Db, threadId: string): Message[] {
  return db.select().from(messages).where(eq(messages.threadId, threadId))
    .orderBy(asc(messages.seq)).all();
}

/**
 * Give a run a conversation, if it has none.
 *
 * The rail lists threads, so a run started from the CLI — or before threads
 * existed — was invisible: the machine had made a video and the product could not
 * show it. This makes everything reachable from one place.
 *
 * Idempotent, because the rail polls: a per-poll thread would breed.
 */
export function adoptRun(db: Db, runId: string, topic: string): string {
  const needle = `"runId":"${runId}"`;
  const existing = db.select().from(messages).all()
    .find((m) => m.payload.includes(needle));
  if (existing !== undefined) return existing.threadId;

  const titled = topic.trim() === "" ? runId : topic.trim();
  const id = createThread(db, titled);
  // The question first. Adopting produced the answer with nothing above it saying
  // what had been asked, and a conversation that starts mid-answer is not one.
  // A run with no topic gets its id rather than an invented question.
  appendMessage(db, {
    threadId: id, role: "you",
    payload: JSON.stringify({ text: topic.trim() === "" ? runId : `make a video about ${titled}` }),
  });
  appendMessage(db, { threadId: id, role: "studio", payload: JSON.stringify({ kind: "run", runId }) });
  return id;
}
