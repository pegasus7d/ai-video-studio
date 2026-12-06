import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Files attached to a conversation.
 *
 * The bytes live on disk under `uploads/<threadId>/`; this is the RECORD of them,
 * and the record is what makes an attachment a thing the system knows about rather
 * than a file that happens to be in a folder. ADR 0010's rule — unrecorded means it
 * did not happen — applies to an attachment as much as to an artifact: a run whose
 * images came from somewhere must be able to say where, afterwards.
 *
 * It also decides the question the disk cannot answer. `uploads/` is a directory a
 * person can drop a file into by hand; a row is the difference between "attached in
 * this conversation at this moment" and "something is in the folder".
 *
 * The primary key is (thread_id, name) because re-attaching the same name means
 * replace — that is what a person means when they pick a better photograph of the
 * same face.
 *
 * `path` is relative to the uploads root, which is what makes S3 a change of root
 * rather than a change of schema.
 */
export const uploads = sqliteTable("uploads", {
  threadId: text("thread_id").notNull(),
  /** The sanitised filename. Its WORDS route a beat to a photograph — see image-match. */
  name: text("name").notNull(),
  /** image | audio | video. Not an enum column: a new kind must not need a migration. */
  kind: text("kind").notNull(),
  bytes: integer("bytes").notNull(),
  /**
   * When a message took these files. Null means still pending, and the composer
   * shows exactly the pending ones — clearing them only in the browser was not
   * enough, because a reload asked the server and got them straight back.
   *
   * A timestamp rather than a delete: the run that message started still needs the
   * bytes, and "attached at 9:04, used at 9:06" is the record of what a video was
   * made from.
   */
  consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
  path: text("path").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [primaryKey({ columns: [t.threadId, t.name] })]);

export type UploadRow = typeof uploads.$inferSelect;
