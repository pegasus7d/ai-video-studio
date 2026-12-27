import type { RecipeNode, RecipeGraph } from "@/lib/recipe-types";
import type { StageView } from "@/lib/types";

/**
 * Where each node sits, top to bottom: the pane beside the chat is taller than it is wide.
 * A level is the longest chain of inputs behind a node, counted over
 * what a node COULD take, so cutting a wire or switching a node off moves nothing.
 * ponytail: no saved positions and no layout library; add `layout:` to the recipe when
 * someone drags a node and wants it kept (ADR 0045).
 */
const [COL, ROW] = [206, 96];

export function layout(graph: RecipeGraph): Map<string, { x: number; y: number }> {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const depth = new Map<string, number>();
  const depthOf = (n: RecipeNode): number => {
    const known = depth.get(n.id);
    if (known !== undefined) return known;
    const d = Math.max(-1, ...n.takes.flatMap((t) => { const up = byId.get(t); return up === undefined ? [] : [depthOf(up)]; })) + 1;
    depth.set(n.id, d);
    return d;
  };
  const taken = new Map<number, number>();
  const at = new Map<string, { x: number; y: number }>();
  // Nodes that run first, so the film's own path reads down the left and the rest sits beside it.
  for (const n of [...graph.nodes].sort((a, b) => Number(b.on) - Number(a.on))) {
    const level = depthOf(n);
    const col = taken.get(level) ?? 0;
    taken.set(level, col + 1);
    at.set(n.id, { x: col * COL, y: level * ROW });
  }
  return at;
}

export type NodeStatus = "off" | "pending" | "running" | "done" | "reused" | "failed" | "skipped";

/** What a node shows: the recipe says whether it is off, the run says the rest. */
export function statusOf(node: RecipeNode, stage: StageView | undefined): NodeStatus {
  if (!node.on) return "off";
  if (stage === undefined) return "pending";
  if (stage.status === "done" && stage.units === 0 && stage.reused > 0) return "reused";
  return stage.status;
}

/** A wire the hand may draw: into a node that takes that input, and is not wired to it already. The server checks again. */
export function canWire(graph: RecipeGraph, from: string, to: string): boolean {
  const takes = graph.nodes.find((n) => n.id === to)?.takes.includes(from) === true;
  return takes && !graph.wires.some((w) => w.from === from && w.to === to);
}
