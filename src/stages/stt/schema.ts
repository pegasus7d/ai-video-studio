import { z } from "zod";

/** Word-level timings are the point: they drive caption cues AND image pacing. */
export const SttIn = z.strictObject({ audioPath: z.string().min(1), text: z.string().min(1) });
export const SttOut = z.strictObject({
  words: z.array(z.strictObject({
    word: z.string().min(1),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().nonnegative(),
  })),
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { stt: { in: z.infer<typeof SttIn>; out: z.infer<typeof SttOut> } }
}
