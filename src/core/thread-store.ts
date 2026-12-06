import { asc, desc, eq, max } from "drizzle-orm";
import type { Db } from "@core/db/client.ts";
import { messages, threads, type Message, type Thread } from "@core/db/chat-schema.ts";

/** Reading and writing conversations. Append-only: a message is never edited. */
export function createThread(db: Db, title: string): string {
  const id = `thr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date();
  db.insert(threads).values({ id, title, createdAt: now, updatedAt: now }).run();
  return id;
}

export function listThreads(db: Db, limit = 50): Thread[] {
  return db.select().from(threads).orderBy(desc(threads.updatedAt)).limit(limit).all();
}

export function renameThread(db: Db, id: string, title: string): void {
  db.update(threads).set({ title }).where(eq(threads.id, id)).run();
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
