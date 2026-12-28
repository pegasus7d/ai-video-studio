import { z } from "zod";
import { FEELING } from "@shared/feeling.ts";

export const TtsIn = z.strictObject({
  text: z.string().min(1),
  /** The voice of the character who says it (ADR 0044); absent: the narrator's, which the provider picks. */
  voice: z.string().min(1).optional(),
  /** How that voice is changed, in the words of `shared/voice-style.ts`; absent: as it is spoken. */
  style: z.string().min(1).optional(),
  /** How this one line is said (ADR 0053); a voice that takes no feeling says it plainly. */
  ...FEELING,
  /** Another go at the line: a voice that keeps its seed moves on from it. Absent: the first. */
  take: z.number().int().min(1).optional(),
  /** The words the scene turns on (ADR 0056), for a tool that picks among takes. */
  keys: z.array(z.string().min(1)).optional(),
});
export const TtsOut = z.strictObject({
  audioPath: z.string().min(1),
  durationMs: z.number().int().positive(),
  sampleRate: z.number().int().positive(),
  /** The voice it was really spoken in, which `avs cast check` holds against the cast. */
  voice: z.string().min(1).optional(),
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { tts: { in: z.infer<typeof TtsIn>; out: z.infer<typeof TtsOut> } }
}
