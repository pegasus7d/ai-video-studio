import { describe, expect, test } from "bun:test";
import { commit, EditGraph, emptyGraph, foldTo, childrenOf, pathTo, branchPoints } from "@core/edit-history.ts";
import { foldLog } from "@core/edits.ts";
import type { EditOp } from "@core/edits.ts";

/**
 * Edit history as a content-addressed DAG, for the same reason the artifacts are one:
 * a node's id is the hash of its parent and its op, so identical histories converge on
 * identical ids without anyone coordinating.
 *
 * The property that makes this worth building rather than a plain undo stack: because
 * `foldLog` is canonical and compose's inputHash is derived from the folded document,
 * every state that has ever been rendered is already in the manifest. Moving back to
 * one is a cache hit.
 */
const retime = (shot: string, seconds: number): EditOp => ({ op: "retime", shot, seconds });
const cut = (shot: string): EditOp => ({ op: "cut", shot });

describe("commit", () => {
  test("the root has no parent and an empty graph folds to no edits", () => {
    const g = emptyGraph();
    expect(g.head).toBeUndefined();
    expect(foldTo(g, g.head)).toEqual(foldLog([]));
  });

  test("committing moves the head and keeps the parent reachable", () => {
    let g = emptyGraph();
    g = commit(g, retime("shot-0001", 4));
    const first = g.head;
    g = commit(g, retime("shot-0002", 6));
    expect(g.head).not.toBe(first);
    expect(g.nodes[g.head!]?.parent).toBe(first);
  });

  test("the same op from the same parent yields the SAME id, so history converges", () => {
    // Content addressing, exactly as artifactId works. Two people making the same
    // edit from the same point have made one edit.
    const a = commit(emptyGraph(), retime("shot-0001", 4));
    const b = commit(emptyGraph(), retime("shot-0001", 4));
    expect(a.head).toBe(b.head);
  });

  test("the same op from a DIFFERENT parent yields a different id", () => {
    const base = commit(emptyGraph(), cut("shot-0005"));
    const a = commit(base, retime("shot-0001", 4));
    const b = commit(emptyGraph(), retime("shot-0001", 4));
    expect(a.head).not.toBe(b.head);
  });
});

describe("moving back and forward", () => {
  test("pathTo returns the ops from root to a node, in order", () => {
    let g = emptyGraph();
    g = commit(g, retime("shot-0001", 4));
    g = commit(g, retime("shot-0002", 6));
    expect(pathTo(g, g.head).map((o) => ("shot" in o ? o.shot : o.op))).toEqual(["shot-0001", "shot-0002"]);
  });

  test("folding to a parent gives the state before the child — this is undo", () => {
    let g = emptyGraph();
    g = commit(g, retime("shot-0001", 4));
    const before = g.head;
    g = commit(g, retime("shot-0001", 9));
    expect(foldTo(g, before).shots["shot-0001"]?.seconds).toBe(4);
    expect(foldTo(g, g.head).shots["shot-0001"]?.seconds).toBe(9);
  });

  test("redo is just moving the head to a child; nothing was deleted", () => {
    let g = emptyGraph();
    g = commit(g, retime("shot-0001", 4));
    const undone = g.head;
    g = commit(g, retime("shot-0001", 9));
    const redone = g.head;
    expect(redone).toBeDefined();
    const redoable = childrenOf({ ...g, head: undone }, undone);
    expect(redoable).toContain(redone!);
  });
});

describe("branching", () => {
  test("two different ops from one parent make two branches, both kept", () => {
    let g = emptyGraph();
    g = commit(g, retime("shot-0001", 4));
    const fork = g.head;
    const a = commit(g, retime("shot-0002", 6));
    const b = commit({ ...g, head: fork }, cut("shot-0002"));
    // b was built from the same graph object, so it must carry a's node too.
    const merged: EditGraph = { nodes: { ...a.nodes, ...b.nodes }, head: b.head };
    expect(childrenOf(merged, fork)).toHaveLength(2);
  });

  test("each branch folds to its own state, independently", () => {
    let g = emptyGraph();
    g = commit(g, retime("shot-0001", 4));
    const fork = g.head;
    const a = commit(g, retime("shot-0002", 6));
    const b = commit({ ...g, head: fork }, cut("shot-0002"));
    expect(foldTo(a, a.head).shots["shot-0002"]?.seconds).toBe(6);
    expect(foldTo(b, b.head).shots["shot-0002"]).toEqual({ cut: true });
  });

  test("branchPoints names the nodes where history forked, for a UI to draw", () => {
    let g = emptyGraph();
    g = commit(g, retime("shot-0001", 4));
    const fork = g.head;
    const a = commit(g, retime("shot-0002", 6));
    const b = commit({ ...g, head: fork }, cut("shot-0002"));
    const merged: EditGraph = { nodes: { ...a.nodes, ...b.nodes }, head: b.head };
    expect(branchPoints(merged)).toEqual([fork!]);
  });

  test("a linear history has no branch points", () => {
    let g = emptyGraph();
    g = commit(g, retime("shot-0001", 4));
    g = commit(g, retime("shot-0002", 6));
    expect(branchPoints(g)).toEqual([]);
  });
});

describe("the property that makes this cheap", () => {
  test("two routes to the same state fold identically, so the render is a cache hit", () => {
    // Set 4 then 9, versus setting 9 directly. Different histories, same video.
    let viaUndo = emptyGraph();
    viaUndo = commit(viaUndo, retime("shot-0001", 4));
    viaUndo = commit(viaUndo, retime("shot-0001", 9));
    const direct = commit(emptyGraph(), retime("shot-0001", 9));
    expect(foldTo(viaUndo, viaUndo.head)).toEqual(foldTo(direct, direct.head));
  });

  test("a graph round-trips through its schema, so it can live in a column", () => {
    let g = emptyGraph();
    g = commit(g, retime("shot-0001", 4));
    g = commit(g, cut("shot-0003"));
    expect(EditGraph.parse(JSON.parse(JSON.stringify(g)))).toEqual(g);
  });
});
