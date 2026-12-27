import { z } from "zod";
import { PictureVerdict } from "@shared/picture-check.ts";

export const ImageIn = z.strictObject({
  prompt: z.string().min(1), width: z.number().int().positive(), height: z.number().int().positive(),
  /** The picture to use as it is, for a painted shot: its place (ADR 0043). */
  still: z.string().min(1).optional(),
  /** Whoever the shot is of, in a film whose characters talk (ADR 0044): their sheet, and which way they look. */
  speaker: z.strictObject({ picture: z.string().min(1), faces: z.enum(["left", "right"]) }).optional(),
});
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
  /** What the picture judge said of the still that was kept, and how many were drawn (ADR 0036). */
  judged: PictureVerdict.extend({ attempts: z.number().int().positive() }).optional(),
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { image: { in: z.infer<typeof ImageIn>; out: z.infer<typeof ImageOut> } }
}
