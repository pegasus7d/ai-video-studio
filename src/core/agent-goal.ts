import type { ToolCallRecord } from "@core/tool.ts";

/**
 * A turn's goal, and the final gate that holds a loop to it (plan 07 §4.5).
 *
 * The measure is computed by CODE from what the turn has done so far — P0/P1 counts
 * over the film with the staged edits folded in, a corpus predicate — never asked of
 * the model. Lower is better and 0 is met. A model that claims success while the
 * number says otherwise is outvoted here, which is the whole point of having one.
 */
export interface Measured {
  readonly value: number;
  /**
   * The part of `value` that blocks (P0). The final gate takes a change off only if
   * THIS rose: "slow everything down" honestly adds P1s, and refusing it would be the
   * measure overruling the person. Absent means all of `value` blocks.
   */
  readonly blocking?: number;
  /** What a model is told it saw: a few lines, worst first. */
  readonly seen: string;
}

export interface Goal {
  readonly measure: (calls: ReadonlyArray<ToolCallRecord>) => Promise<Measured>;
}

/** Take the measure now and write it down as a `look` row, like any other step. */
export async function looked(
  goal: Goal,
  calls: ReadonlyArray<ToolCallRecord>,
  record: (rec: ToolCallRecord) => void,
  caller: string,
  by: "model" | "gate" = "model",
): Promise<Measured> {
  const t0 = Date.now();
  const m = await goal.measure(calls);
  record({
    tool: "look", caller, args: { by }, ok: true,
    result: { value: m.value, seen: m.seen }, measure: m.value, durationMs: Date.now() - t0,
  });
  return m;
}

/** How a turn ended. Here rather than in agent-run.ts so the gate can build one without a cycle. */
export interface DirectResult {
  readonly kind: "acted" | "ask" | "refuse";
  readonly question?: string;
  readonly reason?: string;
  readonly calls: ReadonlyArray<ToolCallRecord>;
  /** With a goal: the measure before and after. `after` absent = nothing changed. */
  readonly measure?: { readonly before: number; readonly after?: number };
}

interface GateState {
  readonly goal: Goal | undefined;
  readonly before: Measured | undefined;
  readonly calls: ReadonlyArray<ToolCallRecord>;
  readonly record: (rec: ToolCallRecord) => void;
  readonly caller: string;
  readonly needLook: () => boolean;
  /** The last measure a `look` took, if any. */
  readonly lastLook: () => Measured | undefined;
}

type Extra = Partial<Pick<DirectResult, "question" | "reason">>;

/**
 * How every turn ends, so the final gate cannot be skipped by an early return.
 *
 * A change nobody looked at is measured here, by code; if it left more P0s than the
 * turn found (`blocking`), it is taken off — the turn becomes a refusal saying so,
 * and nothing is offered. The result always says what was measured: `after` absent
 * means nothing changed, never that something passed.
 */
export function gateOf(s: GateState) {
  return async (kind: DirectResult["kind"], extra: Extra = {}): Promise<DirectResult> => {
    if (s.goal === undefined || s.before === undefined) return { kind, ...extra, calls: s.calls };
    const before = s.before.value;
    const last = s.needLook() ? await looked(s.goal, s.calls, s.record, s.caller, "gate") : s.lastLook();
    const measure = last === undefined ? { before } : { before, after: last.value };
    const p0 = (m: Measured): number => m.blocking ?? m.value;
    if (last !== undefined && p0(last) > p0(s.before)) {
      return {
        kind: "refuse", calls: s.calls, measure,
        reason: `the change added a P0 (${p0(s.before)} → ${p0(last)}), so it was taken off`,
      };
    }
    return { kind, ...extra, calls: s.calls, measure };
  };
}
