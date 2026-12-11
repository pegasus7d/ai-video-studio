export type { TimelineLike } from "@shared/shot-facts.ts";
export { shotFacts } from "@shared/shot-facts.ts";
import { EditOp } from "@core/edits.ts";

/**
 * Reading an edit history, and the shot facts a parser needs from a Timeline.
 *
 * Split out of `editor.ts` because walking a DAG is not routing, and because that
 * module hit the 200-line budget — which is the signal that it had taken on a second
 * job.
 */


/** The ops from the root of a history down to `nodeId`, oldest first. */
export function pathToNode(
  rows: ReadonlyArray<{ id: string; parentId: string | null; op: string }>,
  nodeId: string,
): EditOp[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ops: EditOp[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined = nodeId;
  while (cursor !== undefined && !seen.has(cursor)) {
    seen.add(cursor);
    const row = byId.get(cursor);
    if (row === undefined) break;
    ops.push(EditOp.parse(JSON.parse(row.op)));
    cursor = row.parentId ?? undefined;
  }
  return ops.reverse();
}

