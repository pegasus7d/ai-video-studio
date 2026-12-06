import { z } from "zod";

export const BeatsIn = z.strictObject({ body: z.string().min(1) });

/**
 * One unit in, the whole beat list out. The split itself is the provider's job — a Phase 2
 * LLM provider decides different boundaries than a sentence regex does, and that choice is
 * exactly what the provider seam is for. Downstream stages fan out one unit per beat.
 */
export const BeatsOut = z.strictObject({
  beats: z.array(z.strictObject({
    index: z.number().int().nonnegative(),
    text: z.string().min(1),
    imagePrompt: z.string().optional(),
  })).min(1),
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { beats: { in: z.infer<typeof BeatsIn>; out: z.infer<typeof BeatsOut> } }
}
