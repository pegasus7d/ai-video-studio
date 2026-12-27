import { z } from "zod";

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
  /** A painted shot's reference pictures (ADR 0043); `prompt` is then a whole H3 prompt and `about` the shot in a plain sentence. */
  refs: z.array(z.string().min(1)).min(1).max(3).optional(),
  about: z.string().min(1).optional(),
  /** The line somebody says in the shot, recorded (ADR 0044): the model moves the lips to it, and the clip is cut to it and carries it (ADR 0054). */
  voicePath: z.string().min(1).optional(),
});

export const VideoOut = z.strictObject({
  /** Silent, a seamless loop of `durationMs` (ADR 0030): compose repeats it across the shot. With `frames`, a painted shot. */
  clipPath: z.string().min(1),
  durationMs: z.number().int().positive(),
  /** A painted shot (ADR 0043): exactly this many frames at 24 a second, with its own sound. It plays once, and its shot lasts as long. */
  frames: z.number().int().positive().optional(),
  /** Where in a talking shot its line is heard (ADR 0044). */
  speech: z.strictObject({ startMs: z.number().int().nonnegative(), endMs: z.number().int().positive() }).optional(),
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
