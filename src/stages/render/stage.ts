import { outOf } from "@core/manifest.ts";
import { blockFilesHash } from "@core/block.ts";
import { lookFilesHash } from "@shared/brand.ts";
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
    const { timeline } = outOf(artifact, ComposeOut);
    const blocks = timeline.version === 2
      ? timeline.segments.flatMap((s) => [...s.shots.flatMap((x) => x.elements), ...s.overlays]).flatMap((e) => (e.kind === "block" ? [e.blockId] : []))
      : [];
    return [unit("render-0000", { timeline, ...(blocks.length > 0 ? { blocks: blockFilesHash(blocks) } : {}), look: lookFilesHash() }, ctx.seed)];
  },
});
