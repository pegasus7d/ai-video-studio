import { z } from "zod";
import { defineTool } from "@core/tool.ts";

/**
 * Measure a footage film's clips: cuts, hands and pose, the person's matte, and the
 * camera's path where the profile routes it (plan 07 §4.7). Runs the film again under the `track` profile, where every clip is
 * already ingested and every stage after analysis is a cache hit, so what is paid
 * for is the analysis — minutes, once per clip; a later re-style reuses it.
 *
 * Not local: a director proposes it and a person sees the cost (§4.7).
 * ponytail: §4.7's `what[]` is not offered — every routed analysis runs, each cached per
 * clip, so asking twice is free. Add it when one analysis is worth running alone.
 */
export default defineTool({
  meta: {
    name: "analyze",
    mutates: true,
    costs: "minutes",
    local: false,
    summary: "Measure a footage film's clips (cuts, hands, matte, camera path) so effects can follow them; minutes, cached.",
  },
  input: z.strictObject({
    run: z.string().min(1).describe("A run made from supplied footage."),
  }),
  output: z.strictObject({ runId: z.string() }),
  run: async ({ run }, ctx) => {
    if (ctx.spawn === undefined) throw new Error("this caller cannot start runs");
    return { runId: await ctx.spawn({ kind: "analyze", fromRun: run }) };
  },
});
