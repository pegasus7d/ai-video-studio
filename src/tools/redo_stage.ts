import { z } from "zod";
import { allStages } from "@core/registry.ts";
import { defineTool } from "@core/tool.ts";

/**
 * Re-run ONE stage against frozen input.
 *
 * The cheapest real act a director has. Everything upstream is already a cache hit,
 * so redoing `image` on a film whose picture is wrong costs one image rather than a
 * whole run — a minute against forty. It is also the only honest answer to "FLUX drew
 * something else", which no edit op can express: the op vocabulary moves time and
 * words around, and cannot ask for a different picture.
 *
 * Not offered to the local caller. `set` is free-form `path=value` text, and a flat
 * enum-constrained schema is what makes a 7B's output checkable — an argument it can
 * fill with anything is one it will.
 */
const STAGES = allStages().map((s) => s.kind) as [string, ...string[]];

export default defineTool({
  meta: {
    name: "redo_stage",
    mutates: true,
    costs: "minutes",
    local: false,
    summary: "Re-run one stage of an existing film; everything upstream is reused.",
  },
  input: z.strictObject({
    run: z.string().min(1).describe("The run whose stage should be redone."),
    // From the registry, not from a list written here. A hand-kept list would be a
    // second place to add a stage, and the first one anybody forgets.
    stage: z.enum(STAGES).describe("Which stage to recompute."),
    set: z.array(z.string().min(1)).max(8).optional()
      .describe("Overrides as path=value, e.g. providers.mlx/flux.steps=8."),
  }),
  output: z.strictObject({ runId: z.string() }),
  run: async ({ run, stage, set }, ctx) => {
    if (ctx.spawn === undefined) throw new Error("this caller cannot start runs");
    const runId = await ctx.spawn({
      kind: "redo", fromRun: run, stage,
      ...(set === undefined ? {} : { set }),
    });
    return { runId };
  },
});
