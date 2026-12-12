import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { animatedBeats, motionPrompt } from "@shared/animate.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { ImageOut } from "@stages/image/schema.ts";
import { TtsOut } from "@stages/tts/schema.ts";
import { VideoIn, VideoOut } from "@stages/video/schema.ts";

const pad = (n: number) => String(n).padStart(4, "0");
const indexOf = (unitId: string) => Number(unitId.split("-").at(-1));
/** compose's lead-in plus its tail: the clip covers the first and the last shot whole. */
const BREATH_MS = 300 + 2000;

/**
 * Image-to-video (ADR 0027): a unit for each beat the run's animate level picks, plus
 * every shot marked with the `animate` op. A unit's input is its own beat's only, so
 * marking one more shot on a finished film makes that one clip and reuses the rest.
 */
export default defineStage<"video">({
  kind: "video",
  // Stages reach each other through the manifest, never by import.
  upstream: ["beats", "image", "tts"],
  io: { in: VideoIn, out: VideoOut },

  async plan(upstream, ctx) {
    const beatsArtifact = upstream.find((a) => a.stage === "beats");
    if (beatsArtifact === undefined) return [];
    const beats = outOf(beatsArtifact, BeatsOut).beats;
    const byIndex = <T>(stage: string, parse: (a: (typeof upstream)[number]) => T) =>
      new Map(upstream.filter((a) => a.stage === stage).map((a) => [indexOf(a.unitId), parse(a)]));
    const image = byIndex("image", (a) => outOf(a, ImageOut));
    const tts = byIndex("tts", (a) => outOf(a, TtsOut));
    const { width, height } = ctx.request.canvas;

    const chosen = new Set(animatedBeats(beats.map((b) => b.index), ctx.request.animate, ctx.request.edits.shots));
    return beats.filter((b) => chosen.has(b.index) && image.has(b.index) && tts.has(b.index)).map((b) => {
      const seed = ctx.seed + b.index;
      return unit(`video-${pad(b.index)}`, {
        imagePath: image.get(b.index)!.imagePath,
        // TODO(vision-caption): a supplied still has no imagePrompt, so the narration stands in
        // for its description; a captioning step (qwen2.5-vl 7B, licence check pending) goes here.
        prompt: motionPrompt(b.imagePrompt ?? b.text),
        durationMs: tts.get(b.index)!.durationMs + BREATH_MS,
        width, height,
      }, seed);
    });
  },
});
