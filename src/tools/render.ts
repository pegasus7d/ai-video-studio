import { z } from "zod";
import { defineTool } from "@core/tool.ts";

/**
 * Render a film again, with the edits staged so far applied.
 *
 * Cheap when nothing changed, and that is the design rather than an optimisation:
 * every stage is content-addressed, so a re-render at the same head recomputes the
 * fold in milliseconds, hashes to the same artifacts, and reuses them. A director
 * may therefore render to see its work without each attempt costing a full run.
 */
export default defineTool({
  meta: {
    name: "render",
    mutates: true,
    costs: "minutes",
    local: true,
    summary: "Re-render a film with the staged edits applied. Reuses whatever did not change.",
  },
  input: z.strictObject({
    run: z.string().min(1).describe("The run to re-render."),
    head: z.string().optional()
      .describe("Render at this edit node; omit for the history's current head."),
  }),
  output: z.strictObject({ runId: z.string() }),
  run: async ({ run, head }, ctx) => {
    if (ctx.spawn === undefined) throw new Error("this caller cannot start runs");
    const runId = await ctx.spawn({
      kind: "render",
      fromRun: run,
      ...(head === undefined ? {} : { atNode: head }),
    });
    return { runId };
  },
});
