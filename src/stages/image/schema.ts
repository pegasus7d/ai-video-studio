import { z } from "zod";

export const ImageIn = z.strictObject({ prompt: z.string().min(1), width: z.number().int().positive(), height: z.number().int().positive() });
/** width/height are what the model PRODUCED, which is not always what was requested:
 *  FLUX rounds both down to a multiple of 16, so 960x540 comes back as 960x528. */
export const ImageOut = z.strictObject({
  imagePath: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** Reported by MLX itself. The honest input for the Governor's ramGB. */
  peakMemoryGB: z.number().positive().optional(),
  /**
   * More of the person's own pictures for this beat, when they attached more images
   * than the film has beats. compose gives each its own shot inside the beat.
   */
  morePaths: z.array(z.string().min(1)).optional(),
  /** The supplied file this picture was copied from; equal on consecutive beats = held. */
  source: z.string().min(1).optional(),
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { image: { in: z.infer<typeof ImageIn>; out: z.infer<typeof ImageOut> } }
}
