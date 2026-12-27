import { z } from "zod";

export const TtsIn = z.strictObject({
  text: z.string().min(1),
  /** The Kokoro voice of the character who says it (ADR 0044); absent: the narrator's, which the provider picks. */
  voice: z.string().min(1).optional(),
});
export const TtsOut = z.strictObject({
  audioPath: z.string().min(1),
  durationMs: z.number().int().positive(),
  sampleRate: z.number().int().positive(),
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { tts: { in: z.infer<typeof TtsIn>; out: z.infer<typeof TtsOut> } }
}
