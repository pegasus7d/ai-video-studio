import { z } from "zod";
import { hashJson } from "@core/hash.ts";
import { EditOp, foldLog } from "@core/edits.ts";
import type { Edits } from "@core/edits.ts";

/**
 * Edit history as a content-addressed DAG.
 *
 * A node's id is `hash(parent, op)`, exactly as `artifactId` hashes a unit's identity
 * (ADR 0010). Two people making the same edit from the same point have made ONE edit,
 * and nobody had to coordinate that.
 *
 * The property that makes this worth building rather than an undo stack: `foldLog` is
 * canonical, and compose's `inputHash` derives from the folded document. So every edit
 * state that has ever been rendered is already in the manifest — stepping back to one
 * is a cache hit, not a re-render. Undo is free for the same reason resume is.
 *
 * Nothing is ever deleted. "Undo" moves the head; the abandoned child stays reachable,
 * which is what makes redo trivial and branching fall out for nothing.
 */
export const EditNode = z.strictObject({
  id: z.string().min(1),
  /** Absent on a root node. */
  parent: z.string().min(1).optional(),
  op: EditOp,
  /** What the person typed. Several nodes share one when an instruction meant several ops. */
  instruction: z.string().default(""),
});
export type EditNode = z.infer<typeof EditNode>;

export const EditGraph = z.strictObject({
  nodes: z.record(z.string().min(1), EditNode).default({}),
  /** The node the editor is currently standing on. Absent means "no edits". */
  head: z.string().min(1).optional(),
});
export type EditGraph = z.infer<typeof EditGraph>;

export function emptyGraph(): EditGraph {
  return { nodes: {} };
}

/**
 * Add an op as a child of the current head and stand on it.
 *
 * Committing the same op from the same parent is idempotent: the id is identical, so
 * the node is simply re-occupied rather than duplicated.
 */
export function commit(graph: EditGraph, op: EditOp, instruction = ""): EditGraph {
  const parent = graph.head;
  const id = hashJson(parent === undefined ? { op } : { parent, op });
  const node: EditNode = parent === undefined
    ? { id, op, instruction }
    : { id, parent, op, instruction };
  return { nodes: { ...graph.nodes, [id]: node }, head: id };
}

/**
 * Commit several ops as a chain, all labelled with the instruction that produced them.
 *
 * One instruction can mean several edits: "cut shot 4" is one op, "make it punchier"
 * is a set. A chain rather than one node holding many, so undo can step back through
 * PART of an intent — "punchier went too far on that one shot" — and so the fold
 * needs no new rules.
 */
export function commitMany(
  graph: EditGraph,
  ops: ReadonlyArray<EditOp>,
  instruction: string,
): EditGraph {
  return ops.reduce((g, op) => commit(g, op, instruction), graph);
}

/** The ops from the root down to `id`, oldest first. */
export function pathTo(graph: EditGraph, id: string | undefined): EditOp[] {
  const ops: EditOp[] = [];
  const seen = new Set<string>();
  let cursor = id;
  while (cursor !== undefined) {
    // A cycle cannot occur while ids hash their parent, but a hand-edited column
    // could carry one and an infinite loop is a worse failure than a short path.
    if (seen.has(cursor)) break;
    seen.add(cursor);
    const node = graph.nodes[cursor];
    if (node === undefined) break;
    ops.push(node.op);
    cursor = node.parent;
  }
  return ops.reverse();
}

/** The edit document at a point in history. */
export function foldTo(graph: EditGraph, id: string | undefined): Edits {
  return foldLog(pathTo(graph, id));
}

/** Nodes whose parent is `id`. More than one means history forked here. */
export function childrenOf(graph: EditGraph, id: string | undefined): string[] {
  return Object.values(graph.nodes)
    .filter((n) => n.parent === id)
    .map((n) => n.id)
    .sort();
}

/** Every node with more than one child, for a UI drawing the tree. */
export function branchPoints(graph: EditGraph): string[] {
  const childCount = new Map<string, number>();
  for (const node of Object.values(graph.nodes)) {
    if (node.parent === undefined) continue;
    childCount.set(node.parent, (childCount.get(node.parent) ?? 0) + 1);
  }
  return [...childCount.entries()].filter(([, n]) => n > 1).map(([id]) => id).sort();
}
