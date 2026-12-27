import { z } from "zod";
import { createDb } from "@core/db/client.ts";
import { graphOf } from "@core/recipe-graph.ts";
import { workingRecipe } from "@core/thread-recipe.ts";
import { defineTool, MANIFEST } from "@core/tool.ts";
import { estimateOf } from "@shared/estimate.ts";

/**
 * A thread's recipe, as a director needs it to change one (ADR 0045): every node with the
 * tool it uses, the tools it could use and its settings, and the wires between them.
 */
export default defineTool({
  meta: {
    name: "read_recipe", mutates: false, costs: "ms",
    // ponytail: not offered to the local brain until a pack and an eval ask for it.
    local: false,
    summary: "The thread's pipeline: nodes, their tools and settings, wires, and the Colab cost of a minute of film.",
  },
  input: z.strictObject({ thread: z.string().min(1).describe("The conversation whose recipe to read.") }),
  output: z.strictObject({
    base: z.string(),
    nodes: z.array(z.strictObject({
      id: z.string(), on: z.boolean(), tools: z.array(z.string()), offered: z.array(z.string()),
      settings: z.record(z.string(), z.record(z.string(), z.unknown())),
    })),
    wires: z.array(z.tuple([z.string(), z.string()])),
    estimate: z.string(),
  }),
  run: async ({ thread }, ctx) => {
    const { base, recipe } = await workingRecipe(createDb(ctx.dbPath ?? MANIFEST), thread);
    const graph = graphOf(recipe);
    return {
      base,
      nodes: graph.nodes.map((n) => ({
        id: n.id, on: n.on, tools: [...n.tools], offered: [...n.offered],
        settings: Object.fromEntries(n.settings.map((s) => [s.provider, s.values])),
      })),
      wires: graph.wires.map((w): [string, string] => [w.from, w.to]),
      estimate: `a minute of film: ${estimateOf(recipe, 1).says}`,
    };
  },
});
