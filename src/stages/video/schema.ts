import { z } from "zod";

/**
 * One beat's image-to-video (ADR 0027, superseding 0014 for motion inside a still).
 * Optional: `none` is still a legal terminal, so a film ships without it.
 */
export const VideoIn = z.strictObject({
  /** The beat's still — generated or supplied — and the clip's first frame. */
  imagePath: z.string().min(1),
  /** The picture's description plus a gentle-motion suffix (`shared/animate.ts`, ADR 0029). */
  prompt: z.string().min(1),
  /** How long the filled clip must run: the narration plus the film's breath. */
  durationMs: z.number().int().positive(),
  /** The canvas; the model generates at its own size in the same orientation. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const VideoOut = z.strictObject({
  /** Silent, the still as its first frame, filled to `durationMs`. */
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
