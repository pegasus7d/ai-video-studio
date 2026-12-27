import { z } from "zod";

/** One beat's narration and, when `stt` found them, its word timings (ms from the clip's start). */
export const LipsyncIn = z.strictObject({
  audioPath: z.string().min(1),
  /** The canvas frame rate: a mouth changes at most once a frame. */
  fps: z.number().positive(),
  words: z.array(z.strictObject({ startMs: z.number().int().nonnegative(), endMs: z.number().int().nonnegative() })).optional(),
});

/**
 * A mouth track for one beat (`shared/mouth-track.ts`), and the character it is for.
 * The character rides here because this stage exists only for character films: the
 * profile that routes `lipsync` names the rig on its provider, and compose reads it.
 */
export const LipsyncOut = z.strictObject({
  characterId: z.string().min(1),
  mouth: z.array(z.tuple([z.number().int().nonnegative(), z.number().int().min(0).max(3)])),
});

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    lipsync: { in: z.infer<typeof LipsyncIn>; out: z.infer<typeof LipsyncOut> };
  }
}
