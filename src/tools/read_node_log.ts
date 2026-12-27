import { z } from "zod";
import { createDb } from "@core/db/client.ts";
import { failedNode, nodeTrace } from "@core/node-trace.ts";
import { defineTool, MANIFEST } from "@core/tool.ts";

/**
 * What one node of a run did and said (ADR 0045): its tool, its units, its notes and errors,
 * and the model calls behind it. The page does not show this. It is for the caller who has to
 * say, in one plain line, what went wrong, and fix it.
 */
const clip = (s: string): string => (s.length > 2000 ? `${s.slice(0, 2000)} …` : s);

export default defineTool({
  meta: {
    name: "read_node_log", mutates: false, costs: "ms",
    // ponytail: not offered to the local brain until a pack and an eval ask for it.
    local: false,
    summary: "One node of a run: status, time, notes, errors and model calls. Omit the node to read the one the run failed at.",
  },
  input: z.strictObject({
    run: z.string().min(1).describe("The run to read."),
    node: z.string().min(1).optional().describe("The node (stage) to read; omit for the node a failed run stopped at."),
  }),
  output: z.strictObject({
    node: z.string(), tool: z.string(), seconds: z.number(),
    units: z.strictObject({ planned: z.number(), made: z.number(), reused: z.number(), failed: z.number() }),
    notes: z.array(z.string()), errors: z.array(z.string()),
    calls: z.array(z.strictObject({ purpose: z.string(), model: z.string(), seconds: z.number(), prompt: z.string(), response: z.string() })),
  }),
  run: ({ run, node }, ctx) => {
    const name = node ?? failedNode(run);
    if (name === undefined) throw new Error(`run ${run} did not fail; name the node to read`);
    const t = nodeTrace(createDb(ctx.dbPath ?? MANIFEST), run, name);
    return {
      node: name, tool: t.summary?.providerId ?? "", seconds: (t.summary?.durationMs ?? 0) / 1000,
      units: { planned: t.summary?.planned ?? 0, made: t.summary?.produced ?? 0, reused: t.summary?.reused ?? 0, failed: t.summary?.failed ?? 0 },
      notes: t.notes, errors: t.errors,
      calls: t.calls.map((c) => ({ purpose: c.purpose, model: c.model, seconds: c.durationMs / 1000, prompt: clip(c.prompt), response: clip(c.response) })),
    };
  },
});
