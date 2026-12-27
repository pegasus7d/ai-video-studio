import { z } from "zod";
import { createDb } from "@core/db/client.ts";
import { RecipeOp } from "@core/recipe.ts";
import { recordOps } from "@core/thread-recipe.ts";
import { defineTool, MANIFEST } from "@core/tool.ts";
import { unitsAMinute } from "@shared/estimate.ts";

/**
 * Change a thread's recipe (ADR 0045): a setting, a node's tool, a node on or off, a wire.
 *
 * Every op is checked before any is kept, and a refusal says why, so a caller can retry
 * from it. Costs nothing and runs nothing: the next film made in the thread uses it.
 */
export default defineTool({
  meta: {
    name: "edit_recipe", mutates: true, costs: "ms",
    // ponytail: not offered to the local brain until a pack and an eval ask for it.
    local: false,
    summary: "Change the thread's pipeline with one to three ops: set, tool, off, on, wire, unwire.",
  },
  input: z.strictObject({
    thread: z.string().min(1).describe("The conversation whose recipe to change."),
    ops: z.array(RecipeOp).min(1).max(3).describe("One to three ops; read_recipe says what the nodes, tools and settings are."),
  }),
  output: z.strictObject({ base: z.string(), described: z.array(z.string()) }),
  run: async ({ thread, ops }, ctx) => {
    const done = await recordOps(createDb(ctx.dbPath ?? MANIFEST), thread, ops, ctx.caller, undefined, unitsAMinute);
    if (!done.ok) throw new Error(done.message);
    return { base: done.working.base, described: done.described };
  },
});
