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
  readonly costs: ToolCost;
  /** Needs a person's explicit yes before it runs. */
  readonly approval: boolean;
  /** Offerable to the local 7B: its input must be flat and enum-constrained. */
  readonly local: boolean;
  /** One line, shown to a caller choosing between tools. */
  readonly summary: string;
}

/**
 * What the caller knows that the tool does not.
 *
 * `approved` is set by the chat only on an explicit render intent and by the CLI only
 * on `--approve`. The local loop never sets it, which is the mechanism behind "a render
 * needs a person's yes" rather than a sentence in a prompt that a model may ignore.
 */
export interface ToolContext {
  /** Recorded as the author of anything this call writes. */
  readonly caller: string;
  readonly approved: boolean;
  /** A render is already going; one at a time on this machine. */
  readonly busy: () => boolean;
}

export interface Tool<I, O> {
  readonly meta: ToolMeta;
  readonly input: z.ZodType<I>;
  readonly output: z.ZodType<O>;
  readonly run: (args: I, ctx: ToolContext) => O | Promise<O>;
}

export type ToolRefusalCode = "bad-input" | "bad-output" | "needs-approval" | "busy" | "failed";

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
  const parsed = tool.input.safeParse(args);
  if (!parsed.success) {
    return { ok: false, code: "bad-input", detail: issues(parsed.error) };
  }

  if (tool.meta.mutates) {
    if (tool.meta.approval && !ctx.approved) {
      return {
        ok: false, code: "needs-approval",
        detail: `${tool.meta.name} costs ${tool.meta.costs} and needs the person's yes first`,
      };
    }
    if (ctx.busy()) {
      return { ok: false, code: "busy", detail: "a render is already going; one at a time" };
    }
  }

  let raw: O;
  try {
    raw = await tool.run(parsed.data, ctx);
  } catch (err) {
    return { ok: false, code: "failed", detail: err instanceof Error ? err.message : String(err) };
  }

  const checked = tool.output.safeParse(raw);
  if (!checked.success) {
    return { ok: false, code: "bad-output", detail: issues(checked.error) };
  }
  return { ok: true, value: checked.data };
}

/** `field: message`, joined — readable by a person and by a model asked to try again. */
const issues = (err: z.ZodError): string =>
  err.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
