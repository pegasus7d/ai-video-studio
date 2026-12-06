import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { BeatsIn, BeatsOut } from "@stages/beats/schema.ts";
import { ScriptOut } from "@stages/script/schema.ts";

export default defineStage<"beats">({
  kind: "beats",
  upstream: ["script"],
  io: { in: BeatsIn, out: BeatsOut },
  async plan(upstream, ctx) {
    const script = upstream.find((a) => a.stage === "script");
    if (script === undefined) throw new Error("beats.plan: no script artifact upstream");
    return [unit("beats-0000", { body: outOf(script, ScriptOut).body }, ctx.seed)];
  },
});
