import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { animateCount, motionPrompt, picturesToAnimate, paintedBeats } from "@shared/animate.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { ImageOut } from "@stages/image/schema.ts";
import { MotionOut } from "@stages/motion/schema.ts";
import { TtsOut } from "@stages/tts/schema.ts";
import { VideoIn, VideoOut } from "@stages/video/schema.ts";

const pad = (n: number) => String(n).padStart(4, "0");
const indexOf = (unitId: string) => Number(unitId.split("-").at(-1));
/** compose's lead-in plus its tail: the clip covers the first and the last shot whole. */
const LEAD_IN_MS = 300, TAIL_MS = 2000, BREATH_MS = LEAD_IN_MS + TAIL_MS;
/** H3 starts a line up to 3.3 s in, wherever it is asked to (measured, ADR 0044). A shot in which nobody speaks is the shortest it paints. */
const SPEAKS_AFTER_MS = 3300, SILENT_MS = 4000;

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
  optional: ["motion"],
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

    const ready = beats.filter((b) => image.has(b.index) && (tts.has(b.index) || (b.shot?.talk !== undefined && b.shot.talk.voice === undefined)));
    // A picture the ambient check found nothing moving in keeps its still, unless a shot marks it (ADR 0030 addendum).
    const still = byIndex("motion", (a) => outOf(a, MotionOut).moves === false);
    // A painted shot always gets its clip (ADR 0043), and is not one of the stills to animate or to count.
    const drawn = new Set(paintedBeats(ready, image, ctx.request.edits.shots));
    const all = picturesToAnimate(ready.map((b) => ({ index: b.index, key: image.get(b.index)!.source ?? image.get(b.index)!.imagePath })),
      ctx.request.animate, ctx.request.edits.shots).filter((g) => !drawn.has(g.owner));
    // A fallback beat (no description of its own, quality plan 2) has nothing to animate either.
    const fallback = new Set(beats.filter((b) => b.fallback === true).map((b) => b.index));
    const groups = all.filter((g) => g.forced || (still.get(g.owner) !== true && !fallback.has(g.owner)));
    if (upstream.some((a) => a.stage === "motion")) ctx.report("-", animateCount(groups.length, all.length));
    const longest = new Map([...groups, ...[...drawn].map((i) => ({ owner: i, beats: [i] }))]
      .map((g) => [g.owner, Math.max(...g.beats.map((i) => (tts.get(i)?.durationMs ?? 0) + BREATH_MS))]));
    // A painted shot does not loop, and each of its frames is paid for: its own line, and compose's breath only where it is (ADR 0043).
    const painted = (b: (typeof beats)[number]) => (b.shot?.talk?.voice !== undefined ? tts.get(b.index)!.durationMs + SPEAKS_AFTER_MS
      : Math.max(1000 * (ctx.request.edits.shots[`shot-${pad(b.index)}`]?.seconds ?? b.shot?.seconds ?? 0), b.shot?.talk !== undefined ? SILENT_MS : tts.get(b.index)!.durationMs + (b === beats[0] ? LEAD_IN_MS : 0) + (b === beats.at(-1) ? TAIL_MS : 0)));
    return ready.filter((b) => longest.has(b.index)).map((b) => unit(`video-${pad(b.index)}`, {
      imagePath: image.get(b.index)!.imagePath,
      // TODO(vision-caption): a supplied still has no imagePrompt, so the narration stands in
      // for its description; a captioning step (qwen2.5-vl 7B, licence check pending) goes here.
      prompt: b.shot?.prompt ?? motionPrompt(b.imagePrompt ?? b.text, b.style),
      // The longest shot the clip plays in: past ~3 s the provider slows the loop.
      durationMs: b.shot === undefined ? longest.get(b.index)! : Math.round(painted(b)),
      width, height,
      ...(b.shot === undefined ? {} : { refs: b.shot.refs, about: b.shot.about }),
      ...(b.shot?.talk?.voice === undefined ? {} : { voicePath: tts.get(b.index)!.audioPath }),
    }, ctx.seed + b.index + 100_000 * ((b.shot?.take ?? 1) - 1)));
  },
});
