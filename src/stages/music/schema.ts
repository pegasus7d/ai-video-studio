import { z } from "zod";

/**
 * A music bed under the narration.
 *
 * `sound.md`: "Sound is half of how a film feels, and the viewer notices a
 * silent one before any frame." The film check agreed — `film_silent` fired on
 * six of eight real films, and it is the cheapest finding on the list to close.
 *
 * One unit per film, not per beat: a bed is one continuous thing, and cutting
 * it at every image change is exactly what makes a bed sound stitched.
 */
export const MusicIn = z.strictObject({
  /** How long the bed must cover, from the narration that is already timed. */
  durationMs: z.number().int().positive(),
  /**
   * The feel, as a word a provider can act on — their advice is to pick music
   * by feel and tempo, never by subject.
   */
  mood: z.string().min(1),
  /** Under a voice. -17 dB is `sound.md`'s 0.14 volume. */
  gainDb: z.number(),
});

export const MusicOut = z.strictObject({
  audioPath: z.string().min(1),
  durationMs: z.number().int().positive(),
  gainDb: z.number(),
});

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    music: { in: z.infer<typeof MusicIn>; out: z.infer<typeof MusicOut> };
  }
}
