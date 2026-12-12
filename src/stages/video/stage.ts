import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { animatedBeats, clipOwners, motionPrompt } from "@shared/animate.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { ImageOut } from "@stages/image/schema.ts";
import { TtsOut } from "@stages/tts/schema.ts";
import { VideoIn, VideoOut } from "@stages/video/schema.ts";

const pad = (n: number) => String(n).padStart(4, "0");
const indexOf = (unitId: string) => Number(unitId.split("-").at(-1));
/** compose's lead-in plus its tail: the clip covers the first and the last shot whole. */
const BREATH_MS = 300 + 2000;

/**
 * Image-to-video (ADR 0027, 0030): a unit for each PICTURE among the beats the run's animate
 * level picks, plus every shot marked with the `animate` op — beats showing the same picture
 * share its clip (`clipOwners`). A unit's input is its own picture's only, so marking one
 * more shot on a finished film makes that one clip and reuses the rest.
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

    const chosen = animatedBeats(beats.map((b) => b.index), ctx.request.animate, ctx.request.edits.shots);
    const ready = beats.filter((b) => image.has(b.index) && tts.has(b.index));
    const owners = clipOwners(ready.map((b) => ({ index: b.index, key: image.get(b.index)!.source ?? image.get(b.index)!.imagePath })), chosen);
    const longest = new Map<number, number>();
    for (const [beat, owner] of owners) longest.set(owner, Math.max(longest.get(owner) ?? 0, tts.get(beat)!.durationMs + BREATH_MS));
    return ready.filter((b) => owners.get(b.index) === b.index).map((b) => unit(`video-${pad(b.index)}`, {
      imagePath: image.get(b.index)!.imagePath,
      // TODO(vision-caption): a supplied still has no imagePrompt, so the narration stands in
      // for its description; a captioning step (qwen2.5-vl 7B, licence check pending) goes here.
      prompt: motionPrompt(b.imagePrompt ?? b.text, b.style),
      // The longest shot the clip plays in: past ~3 s the provider slows the loop.
      durationMs: longest.get(b.index)!,
      width, height,
    }, ctx.seed + b.index));
  },
});
