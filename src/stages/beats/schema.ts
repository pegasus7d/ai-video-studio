import { z } from "zod";

export const BeatsIn = z.strictObject({ body: z.string().min(1) });
export const BeatsOut = z.strictObject({
  index: z.number().int().nonnegative(),
  text: z.string().min(1),
  /** Filled by the image stage's prompt builder downstream; absent in Phase 0. */
  imagePrompt: z.string().optional(),
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { beats: { in: z.infer<typeof BeatsIn>; out: z.infer<typeof BeatsOut> } }
}
