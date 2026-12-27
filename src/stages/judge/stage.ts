import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { animalStory } from "@shared/image-prompt-check.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { ImageOut } from "@stages/image/schema.ts";
import { JudgeIn, JudgeOut } from "@stages/judge/schema.ts";
import { VideoOut } from "@stages/video/schema.ts";

const indexOf = (unitId: string) => Number(unitId.split("-").at(-1));

/**
 * The picture judge as a recorded check (ADR 0036): the first and last frame of each clip
 * against the still it was made from, and any generated still the image stage did not
 * already have judged (`ImageOut.judged`). A person's own picture is never judged.
 */
export default defineStage<"judge">({
  kind: "judge",
  // Stages reach each other through the manifest, never by import.
  upstream: ["beats", "image", "video"],
  optional: ["video"],
  io: { in: JudgeIn, out: JudgeOut },

  async plan(upstream, ctx) {
    const beatsArtifact = upstream.find((a) => a.stage === "beats");
    if (beatsArtifact === undefined) return [];
    const { beats } = outOf(beatsArtifact, BeatsOut);
    const prompts = new Map(beats.map((b) => [b.index, b.shot?.about ?? b.imagePrompt ?? b.text]));
    // A painted shot's still is its empty place: nothing to look at, nor to hold the clip against (ADR 0043).
    const painted = new Set(beats.filter((b) => b.shot !== undefined).map((b) => b.index));
    const film = { topic: ctx.request.topic, noPeople: animalStory(ctx.request.topic) };
    const stills = new Map(upstream.filter((a) => a.stage === "image").map((a) => [indexOf(a.unitId), outOf(a, ImageOut)]));
    const clips = upstream.filter((a) => a.stage === "video").map((a) => [indexOf(a.unitId), outOf(a, VideoOut)] as const);
    const id = (i: number) => `judge-${String(i).padStart(4, "0")}`;

    return [
      ...[...stills].filter(([i, s]) => prompts.has(i) && !painted.has(i) && s.judged === undefined && s.source === undefined)
        .map(([i, s]) => unit(id(i), { path: s.imagePath, at: "still" as const, prompt: prompts.get(i)!, ...film }, ctx.seed)),
      ...clips.filter(([i]) => prompts.has(i)).flatMap(([i, c]) => (["first", "last"] as const).map((at) => {
        const still = stills.get(i)?.imagePath;
        return unit(`${id(i)}-${at}`, { path: c.clipPath, at, prompt: prompts.get(i)!, ...film, ...(still === undefined || painted.has(i) ? {} : { reference: still }) }, ctx.seed);
      })),
    ];
  },
});
