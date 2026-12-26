import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { ImageIn, ImageOut } from "@stages/image/schema.ts";

export default defineStage<"image">({
  kind: "image",
  upstream: ["beats"],
  io: { in: ImageIn, out: ImageOut },
  async plan(upstream, ctx) {
    const artifact = upstream.find((a) => a.stage === "beats");
    if (artifact === undefined) throw new Error("image.plan: no beats artifact upstream");
    const { width, height } = ctx.request.canvas;

    return outOf(artifact, BeatsOut).beats.map((beat) =>
      unit(`image-${String(beat.index).padStart(4, "0")}`, {
        prompt: beat.imagePrompt ?? beat.text, width, height,
        ...(beat.subject === undefined ? {} : { plate: true as const }),
        ...(beat.shot === undefined ? {} : { still: beat.shot.refs.at(-1)! }),
      }, ctx.seed + beat.index));
  },
});
