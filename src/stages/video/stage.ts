import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { animateCount, motionPrompt, picturesToAnimate, subjectBeats } from "@shared/animate.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { ImageOut } from "@stages/image/schema.ts";
import { MotionOut } from "@stages/motion/schema.ts";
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
  upstream: ["beats", "image", "tts", "motion"],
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

    const ready = beats.filter((b) => image.has(b.index) && tts.has(b.index));
    // A picture the ambient check found nothing moving in keeps its still, unless a shot marks it (ADR 0030 addendum).
    const still = byIndex("motion", (a) => outOf(a, MotionOut).moves === false);
    // A shot with a 3D subject always gets its clip (ADR 0033), and is not one of the model's to animate or to count.
    const drawn = new Set(subjectBeats(ready, image, ctx.request.edits.shots));
    const all = picturesToAnimate(ready.map((b) => ({ index: b.index, key: image.get(b.index)!.source ?? image.get(b.index)!.imagePath })),
      ctx.request.animate, ctx.request.edits.shots).filter((g) => !drawn.has(g.owner));
    // A fallback beat (no description of its own, quality plan 2) has nothing to animate either.
    const fallback = new Set(beats.filter((b) => b.fallback === true).map((b) => b.index));
    const groups = all.filter((g) => g.forced || (still.get(g.owner) !== true && !fallback.has(g.owner)));
    if (upstream.some((a) => a.stage === "motion")) ctx.report("-", animateCount(groups.length, all.length));
    const longest = new Map([...groups, ...[...drawn].map((i) => ({ owner: i, beats: [i] }))]
      .map((g) => [g.owner, Math.max(...g.beats.map((i) => tts.get(i)!.durationMs + BREATH_MS))]));
    return ready.filter((b) => longest.has(b.index)).map((b) => unit(`video-${pad(b.index)}`, {
      imagePath: image.get(b.index)!.imagePath,
      // TODO(vision-caption): a supplied still has no imagePrompt, so the narration stands in
      // for its description; a captioning step (qwen2.5-vl 7B, licence check pending) goes here.
      prompt: b.world?.motion ?? motionPrompt(b.imagePrompt ?? b.text, b.style),
      // The longest shot the clip plays in: past ~3 s the provider slows the loop.
      durationMs: longest.get(b.index)!,
      width, height,
      ...(b.subject !== undefined && drawn.has(b.index) ? { subject: b.subject } : {}),
      ...(b.world === undefined ? {} : { world: b.world.shot }),
    }, ctx.seed + b.index));
  },
});
