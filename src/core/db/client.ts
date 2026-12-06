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
  const sqlite = new Database(path);
  if (path !== ":memory:") sqlite.exec("PRAGMA journal_mode = WAL;");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS });
  return db;
}
