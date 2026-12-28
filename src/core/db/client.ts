import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Database } from "bun:sqlite";
import { drizzle, type BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import * as schema from "@core/db/schema.ts";

export type Db = BunSQLiteDatabase<typeof schema>;

/** Generated SQL under `drizzle/`, emitted from schema.ts by `bun run db:generate`. */
const MIGRATIONS = new URL("../../../drizzle", import.meta.url).pathname;

/**
 * Opens the manifest and brings it to the current schema. Migrations are generated from
 * `schema.ts` (ADR 0008) and never hand-written, so the table cannot drift from the types
 * that read it — which matters because `manifest.outOf()` parses stored JSON with the
 * stage's CURRENT `io.out` schema rather than trusting what was written.
 */
export function createDb(path: string): Db {
  // SQLite makes the file but not its folder, and a fresh checkout has no artifacts/ yet.
  mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  if (path !== ":memory:") sqlite.exec("PRAGMA journal_mode = WAL;");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  // WAL alone is not enough. Without a busy timeout SQLite returns SQLITE_BUSY the
  // instant a write lock is held rather than waiting for it, and `migrate()` below
  // runs on every open — so two renders started together collide at the busiest
  // moment there is. One died exactly that way, silently, because the spawned
  // child's stdio was ignored and it never reached the point of writing a log.
  // Five seconds is far longer than any write here takes and far shorter than a
  // render, so a genuine deadlock still surfaces rather than hanging forever.
  sqlite.exec("PRAGMA busy_timeout = 5000;");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS });
  return db;
}
