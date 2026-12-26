import { z } from "zod";

/** One chosen clip to finish (ADR 0042): drawn again larger, then given the film's look. Same length, frame rate and sound. */
export const FinishIn = z.strictObject({
  clipPath: z.string().min(1),
  /** The words the clip was made from: the upscaler draws it again, so it needs them. */
  prompt: z.string().min(1),
  /** The pictures it was made from, in the order the prompt names them. */
  references: z.array(z.string().min(1)).min(1).max(3),
});

export const FinishOut = z.strictObject({
  clipPath: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** What was really done; the upscale is left out where there is no GPU server for it. */
  done: z.array(z.enum(["upscale", "look"])).min(1),
});

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    finish: { in: z.infer<typeof FinishIn>; out: z.infer<typeof FinishOut> };
  }
}
