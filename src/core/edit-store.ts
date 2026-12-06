import { asc, eq } from "drizzle-orm";
import type { Db } from "@core/db/client.ts";
import { editNodes } from "@core/db/edits-schema.ts";

/**
 * Reading and writing the edit history.
 *
 * Separate from `manifest.ts`, which is about artifacts and runs — and because that
 * file reached its line budget, which is the signal it had taken on a second subject.
 *
 * Append-only by design. No row is ever updated or deleted: "undo" moves where you
 * are standing and the branch you left stays reachable, which is the whole reason a
 * history is worth storing rather than a draft held in a browser tab.
 */
/**
 * Record an edit node. Idempotent: the id is content-addressed, so re-writing the
 * same edit from the same parent changes nothing.
 */
export function putEditNode(db: Db, row: typeof editNodes.$inferInsert): void {
  db.insert(editNodes).values(row).onConflictDoNothing().run();
}

/** Every node of one history, oldest first. */
export function editNodesFor(db: Db, rootRunId: string): Array<typeof editNodes.$inferSelect> {
  return db.select().from(editNodes)
    .where(eq(editNodes.rootRunId, rootRunId))
    .orderBy(asc(editNodes.createdAt))
    .all();
}
