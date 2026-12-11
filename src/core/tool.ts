import type { z } from "zod";

/**
 * A tool: the only surface a director touches.
 *
 * Two callers share it. A host agent (Claude Code) reads `z.toJSONSchema(input)` and
 * sends JSON; the local 7B picks a name from a closed enum and sends flat args. Both
 * reach this code, so the contract carries its own validation and its own gates —
 * putting either in the caller would mean writing them twice and drifting once.
 *
 * Tools never throw at a caller. A thrown error is a dead turn for the local loop,
 * which cannot read a stack; every failure is a typed refusal it can act on.
 */

/** What a call costs the person, which is what decides whether they get asked. */
export type ToolCost = "ms" | "minutes";

export interface ToolMeta {
  /** Unique; the enum value the local caller picks. */
  readonly name: string;
  /** Writes rows or spawns work. Read-only tools skip every gate. */
  readonly mutates: boolean;
  /** `minutes` draws on the caller's budget; `ms` is free. */
  readonly costs: ToolCost;
  /** Offerable to the local 7B: its input must be flat and enum-constrained. */
  readonly local: boolean;
  /** One line, shown to a caller choosing between tools. */
  readonly summary: string;
}

/**
 * How many minutes-costing calls this caller has left.
 *
 * Nothing here asks a person's permission. The acts a director performs are
 * reversible — edit rows are append-only, undo moves the head, no tool deletes
 * anything — so a prompt before each one would be friction without safety.
 *
 * Time is the thing that is not reversible. A render is twenty to forty minutes of
 * GPU on a fanless 16 GB machine that can only do one at a time, so the guard against
 * a loop that renders four times is a budget that runs out. It doubles as the loop's
 * termination: a director cannot spin, because spinning costs.
 *
 * Only a successful call spends. A refusal costs nothing, or a model could starve
 * itself out of the turn by making two mistakes.
 */
export interface ToolBudget {
  readonly left: () => number;
  readonly spend: () => void;
}

export const budgetOf = (n: number): ToolBudget => {
  let left = Math.max(0, n);
  return { left: () => left, spend: () => { left = Math.max(0, left - 1); } };
};

/** What the caller knows that the tool does not. */
export interface ToolContext {
  /** Recorded as the author of anything this call writes. */
  readonly caller: string;
  /** A render is already going; one at a time on this machine. */
  readonly busy: () => boolean;
  readonly budget: ToolBudget;
  /**
   * Which manifest to read and write. Passed rather than opened inside each tool so
   * a test can point at a temp file — the alternative was a module-level setter, and
   * hidden global state in the one surface two callers share is how a tool starts
   * behaving differently depending on who ran first.
   */
  readonly dbPath?: string;
  /**
   * Start a run. A capability rather than an import, for the same reason `busy` is:
   * a tool may not reach into `api/` (it is the surface `api/` calls), and a context
   * without this is a read-only caller that cannot start work BY CONSTRUCTION —
   * which is a stronger guarantee than a rule saying it should not.
   */
  readonly spawn?: (req: RunRequest) => Promise<string>;
  /**
   * Where a call is written down.
   *
   * In `runTool` rather than in each caller, because a caller that forgets is a
   * caller whose work is invisible — and a director's work is exactly the work
   * nobody should have to take on faith. It also means the CLI and HTTP leave the
   * SAME row, so "check the logs" is one place rather than two.
   */
  readonly onCall?: (call: ToolCallRecord) => void;
  /** Groups the calls of one turn, so a decision reads back in order. */
  readonly turnId?: string;
}

/** One line of the trace. `result` is absent on a refusal; `code` on a success. */
export interface ToolCallRecord {
  readonly tool: string;
  readonly caller: string;
  readonly args: unknown;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly code?: ToolRefusalCode;
  readonly detail?: string;
  readonly durationMs: number;
}

/**
 * What a tool asks for when it wants a render. Deliberately the brief, not a command
 * line: the caller decides how to start work, so the CLI and the server can differ
 * without the tool knowing.
 */
export interface RunRequest {
  readonly kind: "generate" | "render" | "redo";
  readonly topic?: string;
  readonly sources?: string;
  readonly minutes?: number;
  readonly images?: number;
  readonly profileId?: string;
  readonly formatId?: string;
  readonly fromRun?: string;
  readonly atNode?: string;
  readonly stage?: string;
  readonly set?: ReadonlyArray<string>;
}

export const MANIFEST = "artifacts/manifest.db";

export interface Tool<I, O> {
  readonly meta: ToolMeta;
  readonly input: z.ZodType<I>;
  readonly output: z.ZodType<O>;
  readonly run: (args: I, ctx: ToolContext) => O | Promise<O>;
}

export type ToolRefusalCode =
  | "bad-input" | "bad-output" | "busy" | "budget-spent" | "failed";

export type ToolResult<O> =
  | { readonly ok: true; readonly value: O }
  | { readonly ok: false; readonly code: ToolRefusalCode; readonly detail: string };

/** Identity, but it fixes the generics so a tool file needs no type annotation. */
export const defineTool = <I, O>(t: Tool<I, O>): Tool<I, O> => t;

/**
 * Run a tool through its gates.
 *
 * Output is validated as well as input. A tool that returns the wrong shape is a bug
 * that would otherwise reach a model as plausible JSON and come back as a confident
 * wrong edit, which is the hardest kind of failure to trace.
 */
export async function runTool<I, O>(
  tool: Tool<I, O>,
  args: unknown,
  ctx: ToolContext,
): Promise<ToolResult<O>> {
  const started = Date.now();
  const record = (res: ToolResult<O>): ToolResult<O> => {
    try {
      ctx.onCall?.({
        tool: tool.meta.name, caller: ctx.caller, args,
        ...(res.ok ? { ok: true, result: res.value } : { ok: false, code: res.code, detail: res.detail }),
        durationMs: Date.now() - started,
      });
    } catch {
      // A trace that cannot be written must not take the call down with it. Losing a
      // row is bad; losing the render a person asked for because of it is worse.
    }
    return res;
  };

  const parsed = tool.input.safeParse(args);
  if (!parsed.success) {
    return record({ ok: false, code: "bad-input", detail: issues(parsed.error) });
  }

  if (tool.meta.mutates && ctx.busy()) {
    return record({ ok: false, code: "busy", detail: "a render is already going; one at a time" });
  }
  if (tool.meta.costs === "minutes" && ctx.budget.left() <= 0) {
    return record({
      ok: false, code: "budget-spent",
      detail: `no minutes left in this turn; ${tool.meta.name} would spend real GPU time`,
    });
  }

  let raw: O;
  try {
    raw = await tool.run(parsed.data, ctx);
  } catch (err) {
    return record({ ok: false, code: "failed", detail: err instanceof Error ? err.message : String(err) });
  }

  const checked = tool.output.safeParse(raw);
  if (!checked.success) {
    return record({ ok: false, code: "bad-output", detail: issues(checked.error) });
  }
  if (tool.meta.costs === "minutes") ctx.budget.spend();
  return record({ ok: true, value: checked.data });
}

/** `field: message`, joined — readable by a person and by a model asked to try again. */
const issues = (err: z.ZodError): string =>
  err.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
