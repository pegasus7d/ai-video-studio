import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { ComposeOut } from "@stages/compose/schema.ts";
import { RenderIn, RenderOut } from "@stages/render/schema.ts";

export default defineStage<"render">({
  kind: "render",
  upstream: ["compose"],
  io: { in: RenderIn, out: RenderOut },
  async plan(upstream, ctx) {
    const artifact = upstream.find((a) => a.stage === "compose");
    if (artifact === undefined) throw new Error("render.plan: no compose artifact upstream");
    return [unit("render-0000", { timeline: outOf(artifact, ComposeOut).timeline }, ctx.seed)];
  },
});
