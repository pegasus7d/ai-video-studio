import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * The edit history, kept apart from the artifact manifest because it answers a
 * different question: `schema.ts` records what the pipeline PRODUCED, this records
 * what a person ASKED FOR.
 *
 * Append-only and content-addressed, like `artifacts`: a node's id is hash(parent,
 * op), so writing the same edit from the same point twice inserts nothing and a
 * retrying client cannot fork history. No row is ever updated or deleted — "undo"
 * moves where you are standing and the branch you left stays reachable, which is the
 * whole reason a history is worth storing rather than holding a draft in a tab.
 */
export const editNodes = sqliteTable("edit_nodes", {
  id: text("id").primaryKey(),
  /** The render this history hangs off. A graph outlives the runs that render it. */
  rootRunId: text("root_run_id").notNull(),
  /** Null at the root of a history. */
  parentId: text("parent_id"),
  /** The EditOp, as JSON. Validated by `EditOp` before it is written. */
  op: text("op").notNull(),
  /** What the person actually typed, kept for the trace. */
  instruction: text("instruction").notNull().default(""),
  /**
   * How this op was arrived at: "deterministic", "model:<name>", or "unknown".
   *
   * Recorded because ADR 0010's stance is that what is not written did not happen.
   * We computed this and threw it away. Once a model tier exists, "a regex read
   * this" versus "a 7B guessed this" is the first thing anyone will want to know
   * about an edit that produced a bad video.
   *
   * Defaults to "unknown" rather than null: a null would mean "we never asked",
   * which is indistinguishable from a bug.
   */
  evidence: text("evidence").notNull().default("unknown"),
  /**
   * The director turn that staged this node, when one did. `evidence` says WHO; this
   * says which turn, so the calls it made before staging can be read back. Null for
   * a person's edit.
   */
  turnId: text("turn_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});
export type EditNodeRow = typeof editNodes.$inferSelect;
