import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { FinishIn, FinishOut } from "@stages/finish/schema.ts";
import { ImageOut } from "@stages/image/schema.ts";
import { VideoOut } from "@stages/video/schema.ts";

const indexOf = (unitId: string) => Number(unitId.split("-").at(-1));

/** One unit for each clip the film kept (ADR 0042). A clip that cannot be finished is used as it is: compose falls back to it. */
export default defineStage<"finish">({
  kind: "finish",
  // Stages reach each other through the manifest, never by import.
  upstream: ["beats", "image", "video"],
  io: { in: FinishIn, out: FinishOut },

  plan(upstream, ctx) {
    const beats = new Map(upstream.filter((a) => a.stage === "beats").flatMap((a) => outOf(a, BeatsOut).beats).map((b) => [b.index, b]));
    const image = new Map(upstream.filter((a) => a.stage === "image").map((a) => [indexOf(a.unitId), outOf(a, ImageOut).imagePath]));
    return Promise.resolve(upstream.filter((a) => a.stage === "video").flatMap((a) => {
      const index = indexOf(a.unitId);
      const [beat, still] = [beats.get(index), image.get(index)];
      if (beat === undefined || still === undefined) return [];
      return [unit(a.unitId.replace("video", "finish"), {
        clipPath: outOf(a, VideoOut).clipPath, prompt: beat.shot?.prompt ?? beat.imagePrompt ?? beat.text, references: beat.shot?.refs ?? [still],
      }, ctx.seed + index)];
    }));
  },
});
