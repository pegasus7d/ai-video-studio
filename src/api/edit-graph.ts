import { EditOp } from "@core/edits.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";

/**
 * Reading an edit history, and the shot facts a parser needs from a Timeline.
 *
 * Split out of `editor.ts` because walking a DAG is not routing, and because that
 * module hit the 200-line budget — which is the signal that it had taken on a second
 * job.
 */
export interface TimelineLike {
  segments: Array<{
    shots: Array<{ id: string; startMs: number; durationMs: number; assetId: string }>;
    captions: Array<{ text: string; startMs: number; endMs: number }>;
  }>;
  assets: Record<string, string>;
}

/** Shots with the caption words that fall inside them — what the parser needs. */
export function shotFacts(timeline: TimelineLike): ShotFacts[] {
  const seg = timeline.segments[0];
  if (seg === undefined) return [];
  return seg.shots.map((s) => ({
    id: s.id,
    startMs: s.startMs,
    durationMs: s.durationMs,
    cues: seg.captions
      .filter((c) => c.startMs >= s.startMs && c.startMs < s.startMs + s.durationMs)
      .map((c) => c.text),
  }));
}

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

