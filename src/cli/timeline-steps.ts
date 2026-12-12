/**
 * The parts of `avs timeline` that are about WHY a run exists rather than what
 * happened inside it: the director turns around it and the run it came from.
 *
 * Split from `timeline.ts` at the 200-line budget. Pure, like it.
 */

/** One line of the timeline. `next` is the command that shows its full detail. */
export interface TimelineStep {
  depth: number;
  kind: "stage" | "unit" | "call" | "reused" | "turn" | "tool";
  name: string;
  atMs: number;
  durationMs: number;
  ok: boolean;
  detail: string;
  next?: string;
}

/** A director tool call, as `avs timeline` needs it (tool_calls, by run_id or by turn). */
export interface TurnCallFact {
  turnId: string; seq: number; tool: string; caller: string; ok: boolean;
  code?: string; detail?: string; durationMs: number; endedAt: number;
  /** Loop v2: slips code fixed before the tool judged the call, and a `look`'s measure. */
  repaired?: ReadonlyArray<string>; measure?: number;
}

/** Where a re-render came from: runs.from_run/from_node, and the node's own row. */
export interface RunOrigin {
  fromRun: string; fromNode: string;
  instruction?: string; evidence?: string; turnId?: string | null;
}

/** Turns as steps, split by whether they began before the run or after it started. */
export function turnSteps(
  calls: ReadonlyArray<TurnCallFact>, startedAt: number,
): { before: TimelineStep[]; after: TimelineStep[] } {
  const before: TimelineStep[] = [];
  const after: TimelineStep[] = [];
  // Turns in the order they began: the calls may arrive from two queries (by run, and
  // the origin node's turn), so their order is not to be trusted.
  const began = (id: string): number =>
    Math.min(...calls.filter((c) => c.turnId === id).map((c) => c.endedAt - c.durationMs));
  const ids = [...new Set(calls.map((c) => c.turnId))].sort((a, b) => began(a) - began(b));
  for (const turnId of ids) {
    const cs = calls.filter((c) => c.turnId === turnId).sort((a, b) => a.seq - b.seq);
    const start = Math.min(...cs.map((c) => c.endedAt - c.durationMs)) - startedAt;
    const end = Math.max(...cs.map((c) => c.endedAt)) - startedAt;
    const last = cs[cs.length - 1];
    const block: TimelineStep[] = [{
      depth: 0, kind: "turn", name: turnId, atMs: start, durationMs: end - start,
      // A turn is judged by how it ended: a refusal it recovered from is not a failure.
      ok: last?.ok ?? true, detail: `${cs[0]?.caller ?? "?"}  ${cs.length} tool call${cs.length === 1 ? "" : "s"}`,
      next: `avs trace --tools --turn ${turnId}`,
    }];
    for (const c of cs) {
      block.push({
        depth: 1, kind: "tool", name: c.tool, atMs: c.endedAt - c.durationMs - startedAt,
        durationMs: c.durationMs, ok: c.ok,
        detail: [
          c.ok ? "" : `${c.code ?? "refused"}: ${c.detail ?? ""}`,
          c.repaired === undefined ? "" : `repaired: ${c.repaired.join("; ")}`,
          // 0 is the goal met, so presence decides, not truthiness.
          c.measure === undefined ? "" : `measure ${c.measure}`,
        ].filter((x) => x !== "").join("  "),
      });
    }
    (start < 0 ? before : after).push(...block);
  }
  return { before, after };
}

/** The header line that says why this run exists. */
export function originLine(o: RunOrigin | undefined): string {
  if (o === undefined || o.fromRun === "") return "came from      a topic";
  const parts = [`run ${o.fromRun}`];
  // Node ids are 64-char content hashes; 12 is unambiguous in practice, as git's are.
  if (o.fromNode !== "") parts.push(`at node ${o.fromNode.slice(0, 12)}`);
  if (o.instruction !== undefined && o.instruction !== "") parts.push(`"${o.instruction}"`);
  if (o.turnId !== undefined && o.turnId !== null) {
    parts.push(`staged by ${o.evidence ?? "?"} in ${o.turnId}`);
  }
  return `came from      ${parts.join(" · ")}  → avs timeline --run ${o.fromRun}`;
}
