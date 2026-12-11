import { type AnyTool, type ToolCallRecord, type ToolContext } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";

/**
 * The local loop: a model picks a tool, code holds the loop.
 *
 * Code holds it on purpose. A model deciding when it is finished is how round two of
 * the ops eval produced paralysis — sixteen of twenty answers were an empty array
 * with no question — and an empty answer is indistinguishable from a working agent
 * that decided nothing was wrong. So "do nothing" is not expressible here: a turn
 * ends with an act, a question, or an explicit refusal that says why.
 *
 * Three things end a turn, and all three are enforced by this file rather than asked
 * for in a prompt: a question, a tool that costs minutes (a person sees it before
 * more is spent), and a call budget.
 */

/** What the model may answer. Exactly one of the three. */
export type Answer =
  | { readonly tool: string; readonly args: unknown }
  | { readonly ask: string }
  | { readonly done: true };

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
  /**
   * Arguments merged into every tool call, overriding whatever the model said.
   *
   * Which run, what the shots are, the person's own sentence: facts the caller
   * already holds. Making a model echo a fourteen-shot array back is tokens spent
   * on transcription, and a transcription error becomes a refusal it cannot
   * understand. See `INJECTED` in decision.ts for what belongs here.
   */
  readonly inject?: Readonly<Record<string, unknown>>;
}

export interface DirectResult {
  readonly kind: "acted" | "ask" | "refuse";
  readonly question?: string;
  readonly reason?: string;
  readonly calls: ReadonlyArray<ToolCallRecord>;
}

const MAX_CALLS = 6;
/** One retry, then stop. A model that cannot answer twice will not answer five times. */
const MAX_EMPTY = 2;

export async function direct(opts: DirectOptions): Promise<DirectResult> {
  const byName = new Map(opts.tools.map((t) => [t.meta.name, t]));
  const calls: ToolCallRecord[] = [];
  const limit = opts.maxCalls ?? MAX_CALLS;

  // What the model is told happened. Grows by one line a step, rather than by the
  // whole result: a Timeline is thousands of tokens and the window is finite.
  const log: string[] = [];
  let empty = 0;

  const ctx: ToolContext = {
    ...opts.ctx,
    turnId: opts.turnId,
    onCall: (c) => { calls.push(c); opts.ctx.onCall?.(c); },
  };

  while (calls.length < limit) {
    const prompt = [
      opts.request,
      log.length === 0 ? "" : `\nSo far:\n${log.join("\n")}`,
    ].join("\n").trim();

    const answer = await opts.model(prompt);

    if ("ask" in answer) {
      return { kind: "ask", question: answer.ask, calls };
    }

    if ("done" in answer) {
      // Legal only after something was actually done. Otherwise it is the empty
      // answer wearing a different hat.
      empty += 1;
      if (empty >= MAX_EMPTY) {
        return {
          kind: "refuse", calls,
          reason: "the director said it was done without doing anything, twice",
        };
      }
      log.push(
        'You answered "done" without acting. Doing nothing is not an option: ' +
        "either use a tool, or ask one question naming the choices you are between.",
      );
      continue;
    }

    const tool = byName.get(answer.tool);
    if (tool === undefined) {
      const known = [...byName.keys()].join(", ");
      const rec: ToolCallRecord = {
        tool: answer.tool, caller: ctx.caller, args: answer.args, ok: false,
        code: "bad-input", detail: `no tool named ${answer.tool}. Use one of: ${known}`,
        durationMs: 0,
      };
      calls.push(rec);
      opts.ctx.onCall?.(rec);
      log.push(`${answer.tool}: no such tool. Use one of: ${known}`);
      continue;
    }

    const args = { ...(answer.args as Record<string, unknown>), ...(opts.inject ?? {}) };
    const res = await runTool(tool, args, ctx);
    if (res.ok) {
      log.push(`${tool.meta.name}: ${summarise(res.value)}`);
      // A successful mutation ends the turn. Found by reading a trace: "slow it down
      // a bit" staged FOUR separate edit chains for one instruction, because staging
      // costs milliseconds and nothing stopped the loop. A turn is one decision, and
      // a second staging is the model arguing with itself at the person's expense.
      // A REFUSED mutation does not end it — that is a mistake, and the point of
      // feeding refusals back is that the next answer can be different.
      if (tool.meta.mutates) return { kind: "acted", calls };
    } else {
      log.push(`${tool.meta.name} was refused (${res.code}): ${res.detail}`);
    }
  }

  return { kind: "refuse", reason: `used all ${limit} calls without acting`, calls };
}

/** One line, not the whole value: the window is finite and a Timeline is not. */
function summarise(value: unknown): string {
  const text = JSON.stringify(value);
  return text.length <= 240 ? text : `${text.slice(0, 237)}...`;
}
