import { integer, sqliteTable, text, primaryKey } from "drizzle-orm/sqlite-core";

/**
 * Conversations and what was said in them.
 *
 * A conversation is the unit a person works in: one spans a generate, several edits
 * and several renders. Runs were the wrong thing to list in the rail, and
 * localStorage gave one conversation per browser, which is not history.
 *
 * A message stores a REFERENCE, never a copy of pipeline state — the same rule the
 * chat follows in memory. Replaying a thread rebuilds the real state from the
 * manifest, so a message cannot go stale against it.
 */
export const threads = sqliteTable("threads", {
  id: text("id").primaryKey(),
  /** Empty until the first real topic names it; "New video" forever is useless. */
  title: text("title").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  /** Bumped on every message, so the rail can order by recency. */
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  /**
   * A tombstone, not a DROP.
   *
   * The rail adopts any run it can see into a conversation so nothing the machine
   * made is invisible, and adoption decides a run is already spoken for by finding
   * a message naming it. Erasing the messages would therefore resurrect a deleted
   * conversation on the next poll, seconds later, under a new id. Marking the
   * thread dead and keeping its messages is what makes delete stick.
   */
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
});
export type Thread = typeof threads.$inferSelect;

export const messages = sqliteTable("messages", {
  threadId: text("thread_id").notNull(),
  /**
   * Explicit, not derived from a timestamp. Two messages can land in the same
   * millisecond and a tie is a conversation out of order — the exact bug that made
   * a stage_runs test flaky before `seq` was added there.
   */
  seq: integer("seq").notNull(),
  role: text("role").notNull(),
  /** The Reply or the typed text, as JSON. References only. */
  payload: text("payload").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [primaryKey({ columns: [t.threadId, t.seq] })]);
export type Message = typeof messages.$inferSelect;
