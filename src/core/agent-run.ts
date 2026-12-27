import { type AnyTool, type ToolCallRecord, type ToolContext } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import { gateOf, looked, type DirectResult, type Goal, type Measured } from "@core/agent-goal.ts";

export type { DirectResult };

/**
 * The local loop: a model picks a tool, code holds the loop.
 *
 * Code holds it on purpose. A model deciding when it is finished is how round two of
 * the ops eval produced paralysis — sixteen of twenty answers were an empty array
 * with no question — and an empty answer is indistinguishable from a working agent
 * that decided nothing was wrong. So "do nothing" is not expressible here: a turn
 * ends with an act, a question, or an explicit refusal that says why.
 *
 * Without a goal, a successful mutation ends the turn (ADR 0016). With one (plan 07
 * §4.5, loop v2), a turn may take several steps, under rules this file enforces: after
 * a change the next action must be a `look`, a second change is legal only if the
 * measure FELL, and the final gate measures what was never looked at and takes off a
 * change that left things worse. The four-chains trace is the test that keeps it honest.
 */

/** What the model may answer. Exactly one of these. */
export type Answer =
  | { readonly tool: string; readonly args: unknown; readonly why?: string }
  | { readonly ask: string }
  | { readonly look: true }
  | { readonly done: true };

/** Code fixing a small slip before the tool judges it; each repair is named on the row. */
export type Repair = (tool: string, args: Record<string, unknown>) =>
  { readonly args: Record<string, unknown>; readonly repairs: ReadonlyArray<string> };

export interface DirectOptions {
  readonly request: string;
  readonly system: string;
  readonly tools: ReadonlyArray<AnyTool>;
  /** Injected: a loop that needs a running daemon to test is a loop nobody tests. */
  readonly model: (prompt: string) => Promise<Answer>;
  readonly ctx: ToolContext;
  readonly turnId: string;
  /** Hard stop. Not advice — a loop that can spin is one that will. */
  readonly maxCalls?: number;
  /** Wall-clock bound, ms. Checked between rounds; a call in flight finishes. */
  readonly maxMs?: number;
  /**
   * Arguments merged into every tool call, overriding whatever the model said. Facts
   * the caller holds (which run, the shots, the person's sentence) — see `INJECTED`.
   * A function when a fact moves during the turn: the head after a staging.
   */
  readonly inject?: Readonly<Record<string, unknown>>
    | ((calls: ReadonlyArray<ToolCallRecord>) => Readonly<Record<string, unknown>>);
  /** A measure code computes. Present: the turn may take several steps (loop v2). */
  readonly goal?: Goal;
  readonly repair?: Repair;
  /** Told before a call runs, so a stream can show it at once (plan 07 S10). */
  readonly onStart?: (call: { readonly tool: string; readonly args: unknown; readonly why?: string }) => void;
  /** A reason to send a question back ONCE, or undefined to accept it. */
  readonly vetAsk?: (question: string) => string | undefined;
}


const MAX_CALLS = 6;
/** Loop v2's default rounds (plan 07 §4.5). */
const MAX_ROUNDS = 8;
/** One retry, then stop. A model that cannot answer twice will not answer five times. */
const MAX_EMPTY = 2;

export async function direct(opts: DirectOptions): Promise<DirectResult> {
  const byName = new Map(opts.tools.map((t) => [t.meta.name, t]));
  const calls: ToolCallRecord[] = [];
  const goal = opts.goal;
  const limit = opts.maxCalls ?? (goal === undefined ? MAX_CALLS : MAX_ROUNDS);
  const started = Date.now();

  // What the model is told happened. Grows by one line a step, rather than by the
  // whole result: a Timeline is thousands of tokens and the window is finite.
  const log: string[] = [];
  let empty = 0;
  let acted = false;
  let needLook = false;
  let bounced = false;
  const before: Measured | undefined = goal === undefined ? undefined : await goal.measure([]);
  let last = before?.value;
  let seen: Measured | undefined;

  const record = (rec: ToolCallRecord): void => { calls.push(rec); opts.ctx.onCall?.(rec); };
  const ctx: ToolContext = {
    ...opts.ctx,
    turnId: opts.turnId,
    onCall: (c) => { calls.push(c); opts.ctx.onCall?.(c); },
  };
  const end = gateOf({ goal, before, calls, record, caller: ctx.caller, needLook: () => needLook,
    lastLook: () => seen });

  while (calls.length < limit && Date.now() - started < (opts.maxMs ?? Infinity)) {
    const prompt = [
      opts.request,
      before === undefined ? "" : `\nMeasured at the start: ${before.seen}`,
      log.length === 0 ? "" : `\nSo far:\n${log.join("\n")}`,
    ].join("\n").trim();

    const answer = await opts.model(prompt);

    if ("ask" in answer) {
      // After a change, a question is a follow-up: the staged change stands. Ending
      // as a bare question dropped it (measured: edit 12/20 with --with look).
      if (acted) return end("acted", { question: answer.ask });
      const back = bounced ? undefined : opts.vetAsk?.(answer.ask);
      if (back === undefined) return end("ask", { question: answer.ask });
      bounced = true;
      log.push(`You asked "${answer.ask}". ${back}`);
      continue;
    }

    if ("look" in answer && goal !== undefined) {
      const m = await looked(goal, calls, record, ctx.caller);
      seen = m;
      const was = last ?? m.value;
      log.push(`look: ${m.seen}`);
      if (!acted) continue;
      if (m.value === 0) return end("acted");
      if (m.value >= was) return end("acted", { reason: `the measure did not fall (${was} → ${m.value})` });
      last = m.value;
      needLook = false;
      log.push(`The measure fell (${was} → ${m.value}). Change one more thing, or answer done.`);
      continue;
    }

    if (!("tool" in answer)) {
      // `done` — or `look` with nothing to measure, which is the same claim.
      if (acted) return end("acted");
      // Legal only after something was actually done. Otherwise it is the empty
      // answer wearing a different hat.
      empty += 1;
      if (empty >= MAX_EMPTY) {
        return end("refuse", { reason: "the director said it was done without doing anything, twice" });
      }
      log.push(
        'You answered "done" without acting. Doing nothing is not an option: ' +
        "either use a tool, or ask one question naming the choices you are between.",
      );
      continue;
    }

    const why = answer.why === undefined ? {} : { why: answer.why };
    const tool = byName.get(answer.tool);
    if (tool === undefined) {
      const known = [...byName.keys()].join(", ");
      record({
        tool: answer.tool, caller: ctx.caller, args: answer.args, ok: false,
        code: "bad-input", detail: `no tool named ${answer.tool}. Use one of: ${known}`, durationMs: 0, ...why,
      });
      log.push(`${answer.tool}: no such tool. Use one of: ${known}`);
      continue;
    }

    if (tool.meta.mutates && needLook) {
      const detail = "you changed the film and have not looked at the result. Answer look first.";
      record({ tool: tool.meta.name, caller: ctx.caller, args: answer.args, ok: false, code: "look-first", detail, durationMs: 0, ...why });
      log.push(`${tool.meta.name} was refused (look-first): ${detail}`);
      continue;
    }

    const said = { ...(answer.args as Record<string, unknown>) };
    const fixed = opts.repair?.(tool.meta.name, said) ?? { args: said, repairs: [] };
    const given = typeof opts.inject === "function" ? opts.inject(calls) : opts.inject ?? {};
    // A tool is given only the injected keys it takes: a strict input refuses the rest, and
    // check_film refused every call of a footage turn for "facts", "instruction", "film".
    const shape = (tool.input as { shape?: Record<string, unknown> }).shape;
    const extra = shape === undefined ? given : Object.fromEntries(Object.entries(given).filter(([k]) => k in shape));
    const repaired = fixed.repairs.length === 0 ? {} : { repaired: fixed.repairs };
    opts.onStart?.({ tool: tool.meta.name, args: { ...fixed.args, ...extra }, ...why });
    const res = await runTool(tool, { ...fixed.args, ...extra }, {
      ...ctx, onCall: (c) => ctx.onCall?.({ ...c, ...repaired, ...why }),
    });
    if (res.ok) {
      log.push(`${tool.meta.name}: ${summarise(res.value)}`);
      // Without a goal a successful mutation ends the turn. Found by reading a trace:
      // "slow it down a bit" staged FOUR separate edit chains for one instruction. With
      // a goal it must be looked at next; a minutes-costing one always ends the turn.
      // A REFUSED mutation does not end it: the refusal is fed back to be corrected.
      if (tool.meta.mutates) {
        acted = true;
        if (goal === undefined || tool.meta.costs === "minutes") return end("acted");
        needLook = true;
      }
    } else {
      log.push(`${tool.meta.name} was refused (${res.code}): ${res.detail}`);
    }
  }

  return acted ? end("acted")
    : end("refuse", { reason: `used all ${limit} calls without acting` });
}

/** One line, not the whole value: the window is finite and a Timeline is not. */
function summarise(value: unknown): string {
  const text = JSON.stringify(value);
  return text.length <= 240 ? text : `${text.slice(0, 237)}...`;
}
