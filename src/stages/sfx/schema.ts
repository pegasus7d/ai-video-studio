import { z } from "zod";
import { SoundAsk } from "@shared/sounds.ts";

/** One sound effect (ADR 0055). Where it goes in the film is not here: moving a sound does not make it again. */
export const SfxIn = SoundAsk;

export const SfxOut = z.strictObject({
  audioPath: z.string().min(1),
  durationMs: z.number().int().positive(),
  /** How loud the file is, measured: `compose` brings every sound to the same place under the voices from here. */
  lufs: z.number(),
});

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    sfx: { in: z.infer<typeof SfxIn>; out: z.infer<typeof SfxOut> };
  }
}
