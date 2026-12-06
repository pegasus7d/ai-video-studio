import { defineStage, unit } from "@core/stage.ts";
import { ScriptIn, ScriptOut } from "@stages/script/schema.ts";

/** Root of the DAG: its input is the run request, not an upstream artifact. */
export default defineStage<"script">({
  kind: "script",
  upstream: [],
  io: { in: ScriptIn, out: ScriptOut },
  async plan(_upstream, ctx) {
    return [unit("script-0000", {
      topic: ctx.request.topic,
      targetMinutes: ctx.request.targetMinutes,
      sources: ctx.request.sources,
    }, ctx.seed)];
  },
});
