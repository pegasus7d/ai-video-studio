import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Every tool call a director made.
 *
 * ADR 0010: unrecorded means it did not happen. The edit node already says what was
 * staged and who staged it; nothing said what the director LOOKED AT first. A turn
 * that read the check, read the timeline, then staged one op is a decision you can
 * read back. The same op with no trace is one you have to take on faith — and a
 * local 7B's work is exactly the work nobody should take on faith.
 *
 * Refusals are rows too. They are the interesting half: a turn that tried four
 * illegal ops before a legal one is a prompt problem, and the only way to see that
 * is to have kept the four.
 *
 * (turn_id, seq) is the key, so a turn reads back in the order it happened rather
 * than in whatever order the rows were written.
 */
export const toolCalls = sqliteTable(
  "tool_calls",
  {
    turnId: text("turn_id").notNull(),
    seq: integer("seq").notNull(),
    tool: text("tool").notNull(),
    /** Which director: a pack id, `cli`, or the host. */
    caller: text("caller").notNull(),
    /**
     * The run this call concerns: the run it STARTED if it started one (render,
     * redo_stage, generate), otherwise the run it read or changed. Without it a turn
     * was findable only by its id, so "which turns led to this run" had no answer.
     * Null for a call about no run.
     */
    runId: text("run_id"),
    /** JSON, as sent — including the shape that was refused. */
    args: text("args").notNull(),
    ok: integer("ok", { mode: "boolean" }).notNull(),
    result: text("result"),
    code: text("code"),
    detail: text("detail"),
    durationMs: integer("duration_ms").notNull(),
    /** JSON list: what code fixed in the args before the tool judged them (loop v2). */
    repaired: text("repaired"),
    /** On a `look` row: the goal's measure after it (loop v2). */
    measure: integer("measure"),
    /** The model's one-sentence reason, when the decision schema asked for it (plan 07 S10). */
    why: text("why"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.turnId, t.seq] }), index("tool_calls_run").on(t.runId)],
);

export type ToolCallRow = typeof toolCalls.$inferSelect;
