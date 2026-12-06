import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { putEditNode, editNodesFor } from "@core/edit-store.ts";
import { commit, emptyGraph, foldTo } from "@core/edit-history.ts";

/**
 * The edit graph, persisted. Append-only and content-addressed, like `artifacts`:
 * a node's id is hash(parent, op), so writing the same edit twice inserts nothing.
 *
 * It lives in the database rather than the browser because the point of a branching
 * history is that you can come back to it — a draft held in a tab is an undo buffer,
 * not a version system.
 */
const freshDb = (): ReturnType<typeof createDb> =>
  createDb(join(mkdtempSync(join(tmpdir(), "avs-nodes-")), "m.db"));

const node = (id: string, parent: string | undefined, shot: string) => ({
  id, rootRunId: "run_a",
  ...(parent === undefined ? {} : { parentId: parent }),
  op: JSON.stringify({ op: "cut", shot }),
  instruction: `cut ${shot}`,
  createdAt: new Date(),
});

describe("putEditNode", () => {
  test("stores a node and reads it back under its root run", () => {
    const db = freshDb();
    putEditNode(db, node("n1", undefined, "shot-0001"));
    const rows = editNodesFor(db, "run_a");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.instruction).toBe("cut shot-0001");
  });

  test("writing the same node twice is a no-op, not a duplicate or an error", () => {
    // Content-addressed ids mean a client retrying a request cannot fork history.
    const db = freshDb();
    putEditNode(db, node("n1", undefined, "shot-0001"));
    putEditNode(db, node("n1", undefined, "shot-0001"));
    expect(editNodesFor(db, "run_a")).toHaveLength(1);
  });

  test("nodes of another run are not returned", () => {
    const db = freshDb();
    putEditNode(db, node("n1", undefined, "shot-0001"));
    putEditNode(db, { ...node("n2", undefined, "shot-0002"), rootRunId: "run_b" });
    expect(editNodesFor(db, "run_a").map((r) => r.id)).toEqual(["n1"]);
  });

  test("a chain keeps its parent links, so a path can be walked back", () => {
    const db = freshDb();
    putEditNode(db, node("n1", undefined, "shot-0001"));
    putEditNode(db, node("n2", "n1", "shot-0002"));
    const byId = new Map(editNodesFor(db, "run_a").map((r) => [r.id, r]));
    expect(byId.get("n2")?.parentId).toBe("n1");
    expect(byId.get("n1")?.parentId).toBeNull();
  });

  test("two children of one parent both survive — this is the branch", () => {
    const db = freshDb();
    putEditNode(db, node("n1", undefined, "shot-0001"));
    putEditNode(db, node("a", "n1", "shot-0002"));
    putEditNode(db, node("b", "n1", "shot-0003"));
    expect(editNodesFor(db, "run_a").filter((r) => r.parentId === "n1")).toHaveLength(2);
  });
});

describe("round trip through the in-memory graph", () => {
  test("rows rebuild a graph that folds to the same document", () => {
    // The persisted form and the in-memory form must agree, or a reload changes the
    // video.
    let g = emptyGraph();
    g = commit(g, { op: "retime", shot: "shot-0001", seconds: 5 });
    g = commit(g, { op: "cut", shot: "shot-0003" });
    const before = foldTo(g, g.head);

    const db = freshDb();
    for (const n of Object.values(g.nodes)) {
      putEditNode(db, {
        id: n.id, rootRunId: "run_a",
        ...(n.parent === undefined ? {} : { parentId: n.parent }),
        op: JSON.stringify(n.op), instruction: n.instruction, createdAt: new Date(),
      });
    }
    const rebuilt = {
      nodes: Object.fromEntries(editNodesFor(db, "run_a").map((r) => [r.id, {
        id: r.id,
        ...(r.parentId === null ? {} : { parent: r.parentId }),
        op: JSON.parse(r.op) as never,
        instruction: r.instruction,
      }])),
      head: g.head,
    };
    expect(foldTo(rebuilt, g.head)).toEqual(before);
  });
});
