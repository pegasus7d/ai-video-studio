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
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { image: { in: z.infer<typeof ImageIn>; out: z.infer<typeof ImageOut> } }
}
