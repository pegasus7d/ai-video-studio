import { describe, expect, test } from "bun:test";
import { commitMany, emptyGraph, foldTo, pathTo } from "@core/edit-history.ts";
import type { EditOp } from "@core/edits.ts";

/**
 * One instruction can mean several edits.
 *
 * "cut shot 4" is one op; "make it punchier" is a set — tighten some shots, add
 * motion to others. The second is exactly the case an LLM is for, and a design that
 * returns a single op cannot express it. So an instruction commits a CHAIN of nodes
 * that share its text.
 *
 * A chain rather than one node holding many ops, because then undo can step back
 * through part of an intent instead of all of it, and the fold needs no new rules.
 */
const ops: EditOp[] = [
  { op: "retime", shot: "shot-0000", seconds: 2 },
  { op: "motion", shot: "shot-0001", preset: "zoomIn" },
  { op: "cut", shot: "shot-0002" },
];

describe("commitMany", () => {
  test("commits one node per op, in order", () => {
    const g = commitMany(emptyGraph(), ops, "make it punchier");
    expect(Object.keys(g.nodes)).toHaveLength(3);
    expect(pathTo(g, g.head)).toEqual(ops);
  });

  test("every node carries the instruction that produced it", () => {
    const g = commitMany(emptyGraph(), ops, "make it punchier");
    const labels = Object.values(g.nodes).map((n) => n.instruction);
    expect(new Set(labels)).toEqual(new Set(["make it punchier"]));
  });

  test("the head is the last op, so the next edit continues from there", () => {
    const g = commitMany(emptyGraph(), ops, "x");
    expect(g.nodes[g.head!]?.op).toEqual(ops[2]!);
  });

  test("undo steps back through ONE op, not the whole instruction", () => {
    // Part of the reason it is a chain: "punchier" went too far on one shot only.
    const g = commitMany(emptyGraph(), ops, "x");
    const parent = g.nodes[g.head!]?.parent;
    expect(foldTo(g, parent).shots["shot-0002"]).toBeUndefined();
    expect(foldTo(g, parent).shots["shot-0001"]?.from).toBeDefined();
  });

  test("an empty list changes nothing and keeps the head where it was", () => {
    const g = commitMany(emptyGraph(), [], "nothing doing");
    expect(g.nodes).toEqual({});
    expect(g.head).toBeUndefined();
  });

  test("the same instruction committed twice from one parent is idempotent", () => {
    // Content-addressed ids all the way down, so a retried request cannot fork.
    const a = commitMany(emptyGraph(), ops, "x");
    const b = commitMany(emptyGraph(), ops, "x");
    expect(a.head).toBe(b.head);
    expect(Object.keys(a.nodes).sort()).toEqual(Object.keys(b.nodes).sort());
  });
});
