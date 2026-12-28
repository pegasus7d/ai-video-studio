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

    const { beats } = outOf(artifact, BeatsOut);
    // Shot and reverse shot: whoever is seen first looks right all film long, and the other left.
    const seen = [...new Set(beats.flatMap((b) => (b.shot?.talk === undefined ? [] : [b.shot.refs[0]!])))];
    return beats.map((beat) =>
      unit(`image-${String(beat.index).padStart(4, "0")}`, {
        prompt: beat.imagePrompt ?? beat.text, width, height,
        ...(beat.shot === undefined ? {} : { still: beat.shot.start ?? beat.shot.refs.at(-1)! }),
        ...(beat.shot?.talk === undefined ? {} : { speaker: { picture: beat.shot.refs[0]!, faces: seen.indexOf(beat.shot.refs[0]!) % 2 === 0 ? "right" as const : "left" as const } }),
      }, ctx.seed + beat.index));
  },
});
