import { afterAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { putRun, runById } from "@core/manifest.ts";
import { foldLog } from "@core/edits.ts";

/** A migrated, empty database in its own temp dir. */
const freshDb = (): ReturnType<typeof createDb> =>
  createDb(join(mkdtempSync(join(tmpdir(), "avs-run-")), "m.db"));

const dir = mkdtempSync(join(tmpdir(), "avs-migrate-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const MIGRATIONS = join(import.meta.dir, "..", "..", "drizzle");
const sqlFiles = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();

/**
 * Migrating a database that HAS DATA is the only case a user ever hits, and nothing
 * covered it: every other test starts empty. SQLite accepts `ADD COLUMN NOT NULL` with
 * no default on an EMPTY table and refuses it on a populated one — so a broken
 * migration passed the entire suite and failed on the real manifest.
 */
describe("migrations", () => {
  test("a fresh database migrates cleanly", () => {
    expect(() => createDb(join(dir, "fresh.db"))).not.toThrow();
  });

  test("every migration is recorded, so a second open is a no-op", () => {
    const path = join(dir, "twice.db");
    createDb(path);
    expect(() => createDb(path)).not.toThrow();
    const applied = new Database(path)
      .query<{ n: number }, []>("select count(*) as n from __drizzle_migrations").get();
    expect(applied?.n).toBe(sqlFiles.length);
  });

  test("a populated database re-opens without the migrator touching it", () => {
    const path = join(dir, "populated.db");
    createDb(path);
    const raw = new Database(path);
    raw.exec(
      `insert into artifacts (id, project_id, run_id, stage, format_id, unit_id,
        input_hash, provider_id, provider_version, params_hash, seed, status, paths,
        parents, duration_ms) values ('a1','p','r','script','demo','u1','h','prov','1','ph',
        0,'ok','[]','[]',1)`,
    );
    raw.close();
    expect(() => createDb(path)).not.toThrow();
    const rows = new Database(path)
      .query<{ n: number }, []>("select count(*) as n from artifacts").get();
    expect(rows?.n).toBe(1);
  });

  test("no migration adds a NOT NULL column without a default", () => {
    // The exact mistake that broke the real manifest. A static check costs nothing and
    // catches it at the point it is written rather than when someone with data upgrades.
    const offenders: string[] = [];
    for (const file of sqlFiles) {
      for (const line of readFileSync(join(MIGRATIONS, file), "utf8").split("\n")) {
        const isAddColumn = /\bADD\b/iu.test(line) && /\bNOT\s+NULL\b/iu.test(line);
        if (isAddColumn && !/\bDEFAULT\b/iu.test(line)) offenders.push(`${file}: ${line.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("there is at least one migration, or these assertions prove nothing", () => {
    expect(sqlFiles.length).toBeGreaterThan(0);
  });
});

describe("runs.fixtureDir and runs.edits", () => {
  test("a run records where its fixtures were, so a redo can reproduce its params", () => {
    // Without this a redo recomputed `script`: `avs run` injects
    // profile.providers.fixture = { fixtureDir } and `avs redo` could not, so the
    // params hash differed on identical input. Same video, wasted work — and on a
    // profile where script is an LLM, a wasted model call.
    const db = freshDb();
    putRun(db, {
      runId: "r1", projectId: "p", profileId: "mock", formatId: "demo",
      topic: "t", sources: "", targetMinutes: 1, seed: 0,
      fixtureDir: "/abs/fixtures/demo", edits: "{}", startedAt: new Date(),
    });
    expect(runById(db, "r1")?.fixtureDir).toBe("/abs/fixtures/demo");
  });

  test("edits default to an empty document, so every existing row stays valid", () => {
    const db = freshDb();
    db.run(
      "insert into runs (run_id, project_id, profile_id, format_id, topic, target_minutes, seed, started_at)" +
        " values ('old','p','mock','demo','t',1,0,0)",
    );
    expect(runById(db, "old")?.edits).toBe("{}");
    expect(runById(db, "old")?.fixtureDir).toBe("");
  });

  test("a folded edit document round-trips through the column", () => {
    const db = freshDb();
    const edits = JSON.stringify(foldLog([{ op: "cut", shot: "shot-0002" }]));
    putRun(db, {
      runId: "r2", projectId: "p", profileId: "mock", formatId: "demo",
      topic: "t", sources: "", targetMinutes: 1, seed: 0,
      fixtureDir: "", edits, startedAt: new Date(),
    });
    expect(JSON.parse(runById(db, "r2")?.edits ?? "{}")).toEqual(foldLog([{ op: "cut", shot: "shot-0002" }]));
  });
});
