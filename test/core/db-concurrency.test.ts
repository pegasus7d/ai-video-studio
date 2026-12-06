import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { putEditNode, editNodesFor } from "@core/edit-store.ts";

/**
 * Two renders can start at once — the UI allows it, and a person will do it.
 *
 * WAL alone is not enough: with no busy_timeout SQLite returns SQLITE_BUSY the
 * instant a write lock is held instead of waiting for it, and `migrate()` runs on
 * every open, so two processes starting together collide on the busiest moment there
 * is. One render died exactly this way, silently, because the child's stdio was
 * ignored and it never reached the point of writing a log.
 */
const dbPath = (): string => join(mkdtempSync(join(tmpdir(), "avs-busy-")), "m.db");

describe("the manifest under concurrent writers", () => {
  test("declares a busy timeout, not just WAL", () => {
    const db = createDb(dbPath());
    const [row] = db.all<{ timeout: number }>("PRAGMA busy_timeout;" as never);
    expect(row?.timeout).toBeGreaterThan(0);
  });

  test("two connections can both write without one being refused", () => {
    const path = dbPath();
    const a = createDb(path);
    const b = createDb(path);
    const node = (id: string) => ({
      id, rootRunId: "r", op: JSON.stringify({ op: "cut", shot: "shot-0000" }),
      instruction: "cut shot 1", createdAt: new Date(),
    });

    expect(() => {
      putEditNode(a, node("a1"));
      putEditNode(b, node("b1"));
      putEditNode(a, node("a2"));
    }).not.toThrow();
    expect(editNodesFor(a, "r")).toHaveLength(3);
  });

  test("a second connection opening while the first is live does not fail to migrate", () => {
    // migrate() runs on every open. Two processes starting together hit this first.
    const path = dbPath();
    const a = createDb(path);
    expect(() => createDb(path)).not.toThrow();
    expect(editNodesFor(a, "none")).toEqual([]);
  });
});
