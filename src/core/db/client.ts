import { Database } from "bun:sqlite";
import { drizzle, type BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import * as schema from "@core/db/schema.ts";

export type Db = BunSQLiteDatabase<typeof schema>;

/**
 * Phase 0 creates the table inline. This DDL must stay in step with `schema.ts`;
 * drizzle-kit migrations replace it in Phase 1. The manifest contract tests fail loudly
 * if the two drift, which is the only thing currently holding them together.
 */
const DDL = `
CREATE TABLE IF NOT EXISTS artifacts (
  id               TEXT PRIMARY KEY,
  project_id       TEXT NOT NULL,
  run_id           TEXT NOT NULL,
  stage            TEXT NOT NULL,
  format_id        TEXT NOT NULL,
  unit_id          TEXT NOT NULL,
  input_hash       TEXT NOT NULL,
  provider_id      TEXT NOT NULL,
  provider_version TEXT NOT NULL,
  params_hash      TEXT NOT NULL,
  seed             INTEGER NOT NULL,
  status           TEXT NOT NULL,
  paths            TEXT NOT NULL,
  out              TEXT,
  parents          TEXT NOT NULL,
  duration_ms      INTEGER NOT NULL,
  cost_usd         REAL NOT NULL DEFAULT 0,
  error            TEXT,
  created_at       INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS artifacts_identity ON artifacts (
  project_id, format_id, stage, unit_id,
  input_hash, provider_id, provider_version, params_hash, seed
);
CREATE INDEX IF NOT EXISTS artifacts_run        ON artifacts (run_id, stage);
CREATE INDEX IF NOT EXISTS artifacts_stage_unit ON artifacts (project_id, stage, unit_id);
`;

export function createDb(path: string): Db {
  const sqlite = new Database(path);
  sqlite.exec("PRAGMA journal_mode = WAL;");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(DDL);
  return drizzle(sqlite, { schema });
}
