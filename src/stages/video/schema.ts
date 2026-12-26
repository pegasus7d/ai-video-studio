import { z } from "zod";
import { SubjectPick } from "@shared/subject-library.ts";

/**
 * One beat's image-to-video (ADR 0027, superseding 0014 for motion inside a still).
 * Optional: `none` is still a legal terminal, so a film ships without it.
 */
export const VideoIn = z.strictObject({
  /** The beat's still — generated or supplied — and the clip's first frame. */
  imagePath: z.string().min(1),
  /** The picture's description plus a locked-camera suffix (`shared/animate.ts`, ADR 0030). */
  prompt: z.string().min(1),
  /** The longest shot the clip plays in (narration plus the film's breath): past ~3 s the loop is slowed. */
  durationMs: z.number().int().positive(),
  /** The canvas; the model generates at its own size in the same orientation. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** A 3D animal to draw over the still, which shows only the place (ADR 0033). Absent: animate the still. */
  subject: SubjectPick.optional(),
  /** A shot of `models/blender/world.yaml` to repaint in the still's look (ADR 0039); `prompt` is then its motion. */
  world: z.string().min(1).optional(),
});

export const VideoOut = z.strictObject({
  /** Silent, a seamless loop of `durationMs` (ADR 0030): compose repeats it across the shot. */
  clipPath: z.string().min(1),
  durationMs: z.number().int().positive(),
  /** What the model's own clip cost on this machine. */
  msPerFrame: z.number().positive().optional(),
  peakMemoryGB: z.number().positive().optional(),
});

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    video: { in: z.infer<typeof VideoIn>; out: z.infer<typeof VideoOut> };
  }
}
