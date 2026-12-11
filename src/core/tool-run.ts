import type { Tool, ToolContext, ToolResult } from "@core/tool.ts";
import type { z } from "zod";

/**
 * Running a tool, as distinct from being one.
 *
 * Split from `tool.ts` at the 200-line budget, on a seam worth having: that file
 * says what a tool IS — its shape, its gates' inputs, what a caller supplies. This
 * is the one place those gates are actually applied, which is why recording lives
 * here too: a caller that could run a tool without passing through this would be a
 * caller whose work is invisible.
 */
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
