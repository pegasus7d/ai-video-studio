import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { picturesToAnimate, stillOf, subjectBeats } from "@shared/animate.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { ImageOut } from "@stages/image/schema.ts";
import { MotionIn, MotionOut } from "@stages/motion/schema.ts";

const pad = (n: number) => String(n).padStart(4, "0");
const indexOf = (unitId: string) => Number(unitId.split("-").at(-1));

/**
 * The ambient-motion check (ADR 0030 addendum): one unit per picture the animate level
 * would animate, asking whether anything in it moves on its own. A picture a shot is
 * marked to animate is not asked — the mark wins. A unit's input is its picture's own
 * description only, so the answer is reused wherever that picture appears.
 */
export default defineStage<"motion">({
  kind: "motion",
  // Stages reach each other through the manifest, never by import.
  upstream: ["beats", "image"],
  io: { in: MotionIn, out: MotionOut },

  async plan(upstream, ctx) {
    const beatsArtifact = upstream.find((a) => a.stage === "beats");
    if (beatsArtifact === undefined) return [];
    const beats = new Map(outOf(beatsArtifact, BeatsOut).beats.map((b) => [b.index, b]));
    const image = new Map(upstream.filter((a) => a.stage === "image").map((a) => [indexOf(a.unitId), outOf(a, ImageOut)]));
    const pictures = [...image].filter(([i]) => beats.has(i)).map(([index, p]) => ({ index, key: p.source ?? p.imagePath }));
    const drawn = new Set(subjectBeats([...beats.values()], image, ctx.request.edits.shots));
    // A shot with a 3D subject is Blender's (ADR 0033). A fallback beat has no description to judge; the video stage keeps it still (quality plan 2, B).
    return picturesToAnimate(pictures, ctx.request.animate, ctx.request.edits.shots).filter((p) => !p.forced && !drawn.has(p.owner) && beats.get(p.owner)?.fallback !== true).map((p) => {
      const b = beats.get(p.owner)!;
      return unit(`motion-${pad(p.owner)}`, { picture: p.picture, description: stillOf(b.imagePrompt ?? b.text, b.style) }, ctx.seed);
    });
  },
});
