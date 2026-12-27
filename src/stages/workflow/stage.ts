import { FIELD, MAKES } from "@core/medium.ts";
import { defineStage, unit } from "@core/stage.ts";
import { WorkflowIn, WorkflowOut } from "@stages/workflow/schema.ts";

/**
 * A free node (ADR 0049): a dropped-in workflow between two steps. It has no inputs of its own;
 * the recipe wires one node into it, and it works on each thing that node made, one unit a shot.
 * ponytail: it is given the file and a seed. A prompt slot is set by hand on the node; give it the shot's words when a workflow needs them.
 */
export default defineStage<"workflow">({
  kind: "workflow",
  upstream: [],
  io: { in: WorkflowIn, out: WorkflowOut },

  plan(upstream, ctx) {
    return Promise.resolve(upstream.flatMap((a) => {
      const medium = MAKES[a.stage];
      const file = medium === undefined ? undefined : (a.out as Record<string, unknown> | null)?.[FIELD[medium]];
      const index = a.unitId.split("-").at(-1) ?? "0";
      return medium === undefined || typeof file !== "string" ? [] : [unit(`workflow-${index}`, { file, medium }, ctx.seed + Number(index))];
    }));
  },
});
